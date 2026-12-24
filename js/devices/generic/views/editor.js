// Object editor: shows a device object (patch, performance, system settings) with
// the values read from the device, sends each change live, and offers the object's
// own actions (send, store, recall) and a slot browser for its memory banks.
//
// Definition (def.objects[]):
//   key, page, label, size
//   notLive: true                        changes are not sent as they are made (an action sends them)
//   init() -> Uint8Array                 default contents before anything is fetched
//   request(ctx) -> bytes, match(raw) -> bool, decode(raw, ctx) -> Uint8Array
//   fetch(api) -> Promise<Uint8Array>      instead of request/match/decode, for multi-message reads
//   autoLoad: true                       read when the device connects (see GenericContext.loadStandard);
//                                        otherwise read when its page is first shown (after the connect reads)
//   fetchOnOpen: false                   only Get from device reads it (a fetch that waits for the unit to send,
//                                        e.g. the Tempest's export: never started by opening the page)
//   slots.namesOnOpen: true | false      a bank's names are read in the background the first time the bank is shown
//                                        (default: on when they come from a bank dump or a name-only read with no
//                                        question first; generic/namesjob.js: progress and Stop in the slot list,
//                                        slots.bySlot(ctx) for a slow link); slots.autoNames: read when the device
//                                        connects instead
//   sections: [{key, label}]             params with `section` are shown one section at a time; a section with nothing
//                                        to draw for the data now (every parameter hidden, or in groups the layout
//                                        leaves out) is left out of the tabs / list, and the page moves to the nearest
//                                        section that has something when the one shown empties (gallery and kit tabs stay)
//   emptySection(section, data) -> text  shown when no section has anything to draw
//   warning: text | (ctx) -> text        shown as a warning at the top of the page (e.g. a screen the
//                                        device must show for the page's messages to be taken)
//   note: text | (ctx, g) -> text        the page's short note (a function also gets the device's state g)
//   badge(g) -> {text, kind, title, onclick} | null   (opt-in) a small state by the page's title (e.g. "Live" over a
//                                        link: kind '' | 'live' | 'warn' | 'bad'); redrawn on g.emit('badge', key)
//   nameField: {length, get, set, send, chars | allow, upper, keys | group}   the object's name as one text
//                                        box in the page head, with the device's length and characters
//                                        (generic/namefield.js); it replaces the per-character parameters.
//                                        An array gives more boxes (each with its label; the first is the
//                                        object's name), for an object holding several names
//   needs: 'sysex' | [...]               what reading, sending and storing the object need from the
//                                        connection (def.link, see module.js); also on sendAll, actions[],
//                                        slots (needs, recallNeeds, storeNeeds): disabled, with the reason,
//                                        when the current connection cannot carry it
//   galleries: [{..., after: section}]   a gallery with `after` is a tab of this page after that
//                                        section (views/gallery.js); the others are pages of their own
//   params: [...]                        see core/model/memmap.js; plus send(v, ctx, data) -> message(s)
//                                        and dynamic(data, ctx) -> {label, options, format, max, hidden, help}
//                                        for parameters whose meaning depends on other values. After every
//                                        change the other shown controls follow at once: a new list, label
//                                        or range rebuilds the control, a new value (bytes shared with the
//                                        changed one) moves it, a parameter appearing or disappearing
//                                        redraws the page.
//                                        Controls (memmap.js controlKind): options show as a list, except
//                                        a list of over 32 plain amounts ("OFF", "1".."255") on a label
//                                        that does not pick an item (not Program, Bank, Channel, Type...),
//                                        which is a knob; input: 'number' as a typed stored value; the rest
//                                        as knobs. A knob's value is typed as it is shown: "+90", "-3 dB",
//                                        "8k", "0.5" (parse(text) -> value when the text is not enough).
//                                        control: 'list' | 'knob' | 'fader' | 'switch' | 'number' | 'cc' overrides the choice
//                                        ('switch': a panel button with a lamp for a two-option setting, lit
//                                        for the second option: the panel buttons of the Prophet-600;
//                                        'fader': a vertical slide fader, for panels of sliders: the Nymphes;
//                                        it works as a knob does: typed values, wheel, envelope graphs)
//                                        ('list' without options lists every value with its shown text).
//                                        control: 'cc' (or a label such as "CC", "Control No.", "Ctrl #" on
//                                        0-127, or values shown as "CC 7"): a list "Modulation (1)",
//                                        "Volume (7)", "CC 3"; the stored value is unchanged.
//                                        knobScale: 'shown' turns a knob by the shown number, 'raw' by the
//                                        stored value (default: by the stored value, except wide ranges
//                                        whose shown number is squeezed at one end, e.g. a float word).
//                                        readOnly: true shows the value without letting it change.
//                                        Right-click on a control offers "Map to a MIDI input..." (the
//                                        shell's mapControl(g, obj, p)) when canMapControls() is true.
//                                        after(data, value, ctx) -> message?  runs once a change is sent: other
//                                        values the device changes with it (e.g. the VC-2 loading an
//                                        algorithm's INIT PATCH); a returned message is shown.
//   groupInfo: {[group]: {note, table, wide, pattern, draw, envelope, eq}}  a note under a card's title; table: one row per
//                                        parameter with a typed value (for raw or undocumented bytes);
//                                        pattern({data, params, ctx}) -> a pattern model (core/ui/stepgrid.js)
//                                        whose lanes hold step parameters and header parameters: the
//                                        card shows a step grid / tracker instead of controls (the editor
//                                        keeps its view and folded lane groups across redraws, and after
//                                        every change it calls the pattern editor's refresh(): the steps in use
//                                        follow a lane's end given as a function; a step handle may be a
//                                        parameter of its own, not in params, e.g. a tracker column that
//                                        merges several stored states: read with get, written with set,
//                                        sent with send);
//                                        draw({data, params, ctx, set(key, value), prev, g}) -> Element: a
//                                        graphic (algorithm diagram, envelope...) above the card's
//                                        controls, redrawn after every change; prev is the element it
//                                        returned last time (update it in place to keep a drag going);
//                                        set changes a parameter as its control would
//     envelope: {...} | [{...}] | false | (ps, data, ctx) -> spec | [spec] | false (a function of the
//                                        card's parameters, for a group name shared by several sections)
//                                        an envelope graph above the card's controls (core/ui/envgraph.js),
//                                        dragged to change the stages: {keys: {delay, attack, hold, decay,
//                                        sustain, slope, release}} (ADSR, DAHDSR, AD, AR: the keys given
//                                        decide the shape), or {times | rates: [keys], levels: [keys or
//                                        0..1], start, sustain: index} for multi-stage envelopes; optional
//                                        time(v, key, stage) -> seconds, level(v, key) -> 0..1, bipolar,
//                                        label. Cards with knobs labelled Attack and Decay or Release (plus
//                                        Delay, Hold, Sustain, Sustain Time) get one without it; false: none.
//     eq: {bands: [{type, freq, gain, q, on, label}], range, hz, db, qv}  an EQ curve (core/ui/eqgraph.js):
//                                        type 'lowshelf' | 'peak' | 'highshelf' | 'lowcut' | 'highcut';
//                                        freq / gain / q: parameter keys or fixed numbers; hz(v, key) ->
//                                        Hz, db(v, key) -> dB, qv(v, key) -> Q (on the eq or a band;
//                                        default: the number the value shows, "8.0 kHz" = 8000). The
//                                        handles drag frequency and gain, the wheel over one sets its Q.
//   sendParam(p, v, data, ctx)           used when a parameter has no send(); its list may carry sendKey (null: messages
//                                        still queued are never replaced by the next change of the same control)
//   layout: [{group, rows?: [{label, keys}], wide?}]  optional card order, row layout, full-width cards; only the groups
//                                        it lists are drawn (list every group of the params)
//   kit: {...}                           a drum map as one table instead of the cards and the section tabs (views/kit.js,
//                                        its header): a row per instrument of the kit loaded now, named as the unit
//                                        names it, a column per setting, Show all notes, a switch between the maps in
//                                        use, the kit's own actions, a row's name playing its note; kit.section: the
//                                        table is that section's tab only (the other sections show their cards)
//   panel: (e) => {render(body, bar), shows(p), change?(p, v, ctl), settle?(), sync?(), received?(), sent?()}
//                                        a page body of the definition's own instead of the section tabs and cards, made of
//                                        this editor's controls: e has {g, obj, st, data, view, control, groupCard, graph,
//                                        write, shown, render, send, api, slots, fetch, sendWhole, params}. render draws it
//                                        (bar: the place of the section tabs); shows(p): is p on the page now; change: a
//                                        control moved (default: write it, then shown); settle(): called before the object is
//                                        read, sent whole, stored, exported, another target chosen or the page left; sync():
//                                        at the start of every redraw; received(): the unit is about to change the data;
//                                        sent(): the whole object went out. First user: the ZEN-Core tone page
//                                        (defs/zencore-panel.js)
//   sendAll: {label, build(data, ctx)}   sends the whole object (e.g. to the edit buffer)
//     question(data, ctx) -> text        (opt-in) asked first, with Cancel, for a send that writes into the unit's
//                                        memory (a unit without an edit buffer: name the slot and what it holds)
//   actions: [{label, title, run(api)}]  extra buttons (store, initialise...); per action (opt-in, asked at each render):
//     available(g) -> bool               false: not shown (e.g. a function that needs a link bridge this app has not)
//     disabled(g) -> text | null         a text: shown disabled, the text as its tooltip (why not now)
//   target: {label, options(ctx) -> [[value, label]], value(), set(value)}
//                                        which copy on the device is edited (e.g. patch mode or a part)
//   receive(raw, data, ctx) -> Uint8Array | null   apply a message the device sent on its own
//   name(data) -> string                 display name
//   namesFrom: [object key]              other objects whose slot names its parameter lists show (dynamic options
//                                        built from ctx.names): the page redraws when those names arrive
//   toSyx(data, ctx) / fromSyx(msgs)     .syx export and import
//   readOnly: true                       the page only shows what the unit holds: no Import from Head Library
//   mainlib: false                       holds no sound to file (a page of controllers): no Import from Head Library
//   slots: {label, banks: [[value, label]], count, slotLabel(bank, i),
//           fetch(api, bank, slot) -> Promise<Uint8Array>, recall(bank, slot, ctx),
//           store(bank, slot, ctx, data), writable(bank), name(data),
//           play(api, bank, slot) (async Play, instead of sending recall()),
//           storeQuestion(bank, slot, ctx, data) -> text (opt-in: Store's question instead of the generic one, e.g.
//           naming the slot and the program it holds now; the Generator page asks it too)}  (more in ../objects.js)
//   generator: true | {...}              opt in to the sound generator: a Generator page (views/generator.js, logic in
//                                        ../generator.js) with Genetics (children of two sounds: mix, morph, mutate,
//                                        random; parts kept from the mother), the Morpher (A to B, a pad over two
//                                        settings or four sounds, played as it moves) and the Patch Maker (each part
//                                        from another sound). It works from params: lists pick one of their values,
//                                        knobs take a number in their range (dynamic() on the result, so a list follows
//                                        the type chosen first); hidden, readOnly, input: 'number' (raw values),
//                                        generator: false, the name box's characters and groupInfo table cards are
//                                        left alone; writes go through writeParam (get / set, bits, signed, bias);
//                                        relayout / after() parameters go first, their after() runs; the result goes
//                                        through toSyx / fromSyx (the object's load fix-ups). Settings, all optional:
//     parts: [{key, label, keys | groups | sections | offsets | test(p)}]   what can be kept or taken from another
//                                        sound (default: the sections, else the groups; a name box adds "Name")
//     exclude: [key | group] | (p) => bool   more parameters left alone
//     range(p, data) -> {min, max} | null   a narrower range to generate in (e.g. a step's note 0-128 of a byte)
//     fix(data, ctx) -> data             the definition's own clean-up of a result
//     normalise: false                   skip the toSyx / fromSyx pass
//     send: 'auto' | 'all' | 'params' | 'none'   how results go to the unit (default: 'auto' = sendAll once, then
//                                        each changed parameter's own message, for a live object with sendAll; 'all'
//                                        = sendAll each time (notLive); 'params' = changed parameters (no sendAll))
//     morph: false | {keep: [part keys]}  no Morpher, or parts it leaves as A
//     file: {accept, label, read(bytes, name) -> [{data, name, label}], save(data) -> {bytes, name}, saveLabel}
//                                        the device's own files for File… and Save (default: .syx through
//                                        def.libraryItems / fromSyx and toSyx)
//     page                               the page's label (default "Generator")
//     discrete: [key | group] | (p) => bool   knobs generated as lists (mix: a parent's value; morph: A's up to half way,
//                                        then B's; random: any value in range): intervals, values no message carries
//     shorter: true                      the whole object instead of the changes when that is fewer bytes
//     progress: true                     a slow object: the brood child by child with its progress shown, the morpher
//                                        worked out when the slider pauses
//     first: [key | group]               genes made before the rest (e.g. an FM voice's algorithm, which allow() reads)
//     allow(p, src, d, {options, ctx}) -> bool   may p take its value from sound src for the result d? (a child: the
//                                        other parent instead, else the mother's; the patch maker: the base's, reported)
//     options: [{key, label, help, on}]  switches shown above the tools; their state reaches allow()
//     range(p, data) -> {values}         for a list: only these values (e.g. a model's algorithms)
//     shorter: 'time'                    the whole object when it is quicker to send than the changes (each SysEx
//                                        message waits the device's pause)
//     locks: true                        a changed value read only in the sound sent before (the unit takes no change
//                                        of it there): the whole object
//     write(p, d, v, ctx) -> bool | undefined   the definition's own write of a generated value (results, the pad, the
//                                        change list's copy; undefined: writeParam), e.g. a mode change without the
//                                        editor's memory of the other mode's settings
//     pad: [key | group] | (p) => bool   more knobs for the morpher's pad: dynamic ones whose range stays (a timbre's
//                                        knobs); one hidden or read only in the sound is left alone
//     pause(m) -> ms                     the page waits this long after message m before the next, every send in
//                                        order (a unit that switches a mode a moment after its message)
//     note: text                         a short line above the page's tools (e.g. what Play cannot send)
//     leave(p, d, {options, ctx}) -> bool   a gene left as it is in the result made so far (the mother's, the Patch
//                                        Maker's base), for every kind of child and the morpher (e.g. a zone outside
//                                        the result's key ranges)
//     playInto: {slot(ctx), bank, label(slot), held(slot, ctx), read(api, slot), write(data, slot, ctx), syx(data, slot,
//                                        ctx), none(ctx)}   a unit without an edit buffer (every send writes a program):
//                                        Play, the morpher and the Patch Maker write results into that slot (e.g. the
//                                        user program chosen on this page; sendMode 'into'), read and kept first (the
//                                        device's state and a Branch Library entry "Backup of <slot> before the
//                                        Generator", so a reload finds it); leaving the Generator page or the device while
//                                        a result is there asks: keep it, or put the backup back (written, read back and
//                                        compared). The device question goes through g.leaveGuards (module.js
//                                        beforeLeave, the shell's route())
//   The page's changes give p.send(v, ctx, to, from) and sendParam(p, v, to, ctx, from) the sound sent before: null
//   there = no message from that sound (the whole object); [] = nothing, other parameters' messages carry the bytes.
//   shorter 'time' also counts def.gapAfter. A parameter hidden in the result sends nothing (another algorithm's page
//   on the same bytes); each change is keyed by its parameter's key, not a sendKey others share.
//
// Grooveboxes and workstations (def.groove: the Pattern, Song, Pads and Mixer pages; every field in groove-common.js's
// header and intdocs/GROOVEBOX_CONTROLS.md). Recording and step input are opt-in per definition (row 66):
//   groove.record: { live, trRec, tracker }   live MIDI capture (record bar: count-in, click, quantize, Overdub /
//                                        Replace, loop passes, controller moves into the lanes), TR-REC for rhythm
//                                        parts, the Tracker view with step entry (groove-record.js)
//   groove.motion: { controls | (pattern, part) -> controls, perStep }   knob lanes; perStep: each step its own value
//   groove.ctlLabel / ctlRange, groove.patterns.embedded / window, groove.transport.unit: false   a device page that
//                                        holds the Pattern page itself (the K2000's Songs: a song's events)

import { h, clear, toast, confirmDialog, downloadBlob, pickFiles, safeFileName, shortNote, contextMenu, badge } from '../../../core/ui/dom.js';
import { icon } from '../../../core/ui/icons.js';
import { rich, plainIcons } from '../../../core/ui/inline-icons.js';
import { knob, fader, selectField, numberField, switchField } from '../../../core/ui/controls.js';
import { patternEditor } from '../../../core/ui/stepgrid.js';
import { findStepLanes, stepModel } from '../step-lanes.js';
import { envelopeGraph, findEnvelopes } from '../../../core/ui/envgraph.js';
import { eqGraph } from '../../../core/ui/eqgraph.js';
import { readParam, writeShown, paramRange, formatParam, parseParam, paramScale, controlKind, listOptions, ccOptions } from '../../../core/model/memmap.js';
import { sysexMessages } from '../../../core/midi/smf.js';
import { sendOut, isEcho, objectApi, loadObject, canFetch, bankNames, canScan } from '../objects.js';
import { checkStored, notStored } from '../storecheck.js';
import { startNamesJob, autoNamesOn, readThisSession } from '../namesjob.js';
import { importFromMainLibrary } from './mainlib-pick.js';
import { openChoicesNotice } from './choices.js';
import { galleryGrid, galleryNote } from './gallery.js';
import { kitView } from './kit.js';
import { nameInput } from '../namefield.js';
import { multiParts } from './multi.js';
import { syxBytes } from '../fulldump.js';

export function editorView(root, g, params = {}, obj) {
  const st = { bank: obj.slots?.banks?.[0]?.[0] ?? 0, section: obj.sections?.[0]?.key, patternView: {}, patternState: {} };
  g.activeObject = obj.key; // mapped controllers (MIDI inputs) change the page shown last first
  const data = () => g.objectData[obj.key] || (g.objectData[obj.key] = obj.init());
  const loaded = () => !!g.loadedKeys?.has(obj.key);
  const head = h('div.obj-top');
  const barEl = h('div'); // the section tabs: kept across renders, so keyboard focus stays on them
  const body = h('div');
  const slotsEl = h('div');
  root.append(head, obj.panel ? h('div', barEl, body) : obj.slots ? h('div.row.editor-split', h('div.grow', barEl, body), slotsEl) : h('div', barEl, body));

  const send = (out, key) => sendOut(g, out, key);
  const api = objectApi(g, obj, { refresh: () => render() });
  // obj.multi.tab: the parts table as a tab of this page (views/multi.js multiParts); a part's name opens its section
  const parts = obj.multi?.tab ? multiParts(g, obj, { render: () => render(), openPart: (i) => { st.section = obj.multi.section(i); render(); } }) : null;
  // a button that needs something the connection may not carry (def.link): disabled, saying why
  const gate = (needs, attrs = {}) => (!needs || !g.cannot || g.can(needs) ? attrs : { ...attrs, disabled: true, title: g.cannot(needs) });
  const slotNeeds = () => obj.slots?.needs ?? obj.needs;

  // ------------------------------------------------------------ device I/O
  async function fetchObject() {
    if (!canFetch(obj)) return;
    panel?.settle?.();
    try {
      g.setBusy(1, `Reading ${obj.label}`);
      g.loading.add(obj.key);
      await loadObject(g, obj, api);
      toast(`${obj.label} received`, 'good', 1500);
    } catch (err) { g.error(err, `Read ${obj.label}`); } finally { g.loading.delete(obj.key); g.setBusy(0); }
  }

  const offs = [
    g.on('object', (key) => { if (key === obj.key) render(); }),
    g.on('names', (key) => { if (key === obj.key && obj.slots) renderSlots(); if (obj.namesFrom?.includes(key)) render(); }),
    g.on('refresh', () => render()),
    g.on('badge', (key) => { if (key === obj.key && obj.badge) renderHead(); }),
    // a names read in the background: its progress in the slot list; once over, the bank shown may have its turn
    g.on('names-job', (job) => {
      if (!obj.slots) return;
      clearTimeout(st.jobTimer);
      if (job) st.jobTimer = setTimeout(() => { if (alive) renderSlots(); }, 150); // a dump's names come in a burst
      else { renderSlots(); autoNames(); }
    }),
  ];
  if (obj.receive) {
    const onMsg = (_msg, raw) => {
      if (!raw || isEcho(g, raw)) return;
      const next = obj.receive(raw, data(), g.ctx);
      if (next) { panel?.received?.(); g.objectData[obj.key] = Uint8Array.from(next); render(); }
    };
    g.client.on('unsolicited', onMsg);
    offs.push(() => g.client.off?.('unsolicited', onMsg));
  }

  function change(p, v, ctl) {
    if (panel?.change) panel.change(p, v, ctl);
    else if (write(p, v)) shown(p, ctl);
  }
  /** Set a parameter and send it (quiet: not sent); false when the value is the one it has. */
  function write(p, v, quiet = false) {
    const d = data();
    if (!writeShown(d, p, v, g.ctx)) return false;
    if (quiet) return true;
    const value = readParam(d, p);
    const out = p.send ? p.send(value, g.ctx, d) : obj.sendParam?.(p, value, d, g.ctx);
    if (out) send(out, out.sendKey === undefined ? `${obj.key}:${p.sendKey || p.key}` : out.sendKey);
    return true;
  }
  /** The page after parameter p was changed with control ctl. */
  function shown(p, ctl) {
    ctl?.setState?.(null);
    const said = p.after?.(data(), readParam(data(), p), g.ctx);
    if (said) toast(said, 'info');
    if (p.relayout || p.after || shownSetChanged() || !follow(p.key)) render();
    else { renderHead(); for (const name of drawn.keys()) paint(name); for (const el of patterns.values()) el.refresh?.(); }
  }

  // ------------------------------------------------------------ controls
  const view = (p) => (p.dynamic ? { ...p, ...p.dynamic(data(), g.ctx) } : p);
  const paramByKey = new Map((obj.params || []).map((p) => [p.key, p]));
  const asView = (p) => { try { return view(p); } catch { return p; } };
  const shownControls = new Map(); // key -> the control shown for it (graphs move them along)

  // A change can alter other controls: a dynamic parameter's list, label or range (the SYSTEM-8's waves follow its
  // VARIATION), or a value sharing bytes with the changed one. Each control remembers what it showed; after a
  // change the controls whose meaning changed are rebuilt in place and the others take their new value. A
  // parameter appearing or disappearing (dynamic hidden), or a table row changing meaning, redraws the page.
  const shownAs = new Map(); // key -> {sig, v, group}
  const sigOf = (p, v) => (p.dynamic ? JSON.stringify([p.label, p.readOnly, p.min, p.max, p.input, p.control, p.options?.map((o) => o[1]), formatParam(p, v)]) : '');
  let hiddenSig = '';
  const gridLanes = []; // the lanes drawn as step grids: a step that hides empties its cell, only a whole lane redraws
  const hiddenNow = () => {
    const d = data();
    let s = '';
    const inGrid = new Set(gridLanes.flat());
    for (const p of obj.params || []) {
      if (!p.dynamic || p.hidden || inGrid.has(p) || (panel ? !panel.shows(p) : sections && p.section !== undefined && p.section !== st.section)) continue;
      try { s += p.dynamic(d, g.ctx).hidden ? '1' : '0'; } catch { s += '?'; }
    }
    for (const l of gridLanes) s += l.every((p) => asView(p).hidden) ? 'x' : 'o';
    return s;
  };
  // a change can also empty another section or fill one (the section list follows): see sectionsShown()
  const shownSetChanged = () => hiddenNow() !== hiddenSig || sectionsSig() !== shownSectionsSig;
  /** Brings the other shown controls up to date after a change; false when the page must be redrawn instead. */
  function follow(changedKey) {
    const d = data();
    for (const [key, el] of [...shownControls]) {
      if (key === changedKey) continue; // the turned control already shows its value
      const p0 = paramByKey.get(key);
      const was = shownAs.get(key);
      if (!p0 || !was) continue;
      let p;
      try { p = view(p0); } catch { continue; }
      const v = readParam(d, p);
      if (sigOf(p, v) !== was.sig) {
        if (was.table) return false;
        el.replaceWith(control(p0, was.group, was.row));
      } else if (v !== was.v) { el.setValue?.(v); was.v = v; }
    }
    return true;
  }
  // a knob's turn by the shown number (shownScale) is worked out once per definition parameter
  const scales = new WeakMap();
  const scaleOf = (p0, p) => {
    if (p0.dynamic) return paramScale(p);
    if (!scales.has(p0)) scales.set(p0, paramScale(p));
    return scales.get(p0);
  };

  // Right-click on a control: "Map to a MIDI input..." when a controller input is chosen (the shell's
  // canMapControls / mapControl); otherwise the browser's own menu
  function mappable(el, p0) {
    el.addEventListener('contextmenu', (ev) => {
      const shell = g.host?.shell;
      if (typeof shell?.mapControl !== 'function' || (shell.canMapControls && !shell.canMapControls())) return;
      ev.preventDefault();
      contextMenu(ev, [{
        label: 'Map to a MIDI input...',
        title: `Move a control on your MIDI controller to change ${p0.label}`,
        run: () => Promise.resolve(shell.mapControl(g, obj, p0)).catch((err) => g.error(err, 'Map to a MIDI input')),
      }]);
    });
    return el;
  }

  // Inside a card the card's title is not repeated: "Part 1 Receive Channel" in "Part 1" reads
  // "Receive Channel" (the tooltip keeps the full name).
  // What is left starts with a capital ("Delay time" in "Delay" reads "Time").
  const shortLabel = (label, group) => (group && label.length > group.length + 1 && label.startsWith(`${group} `)
    ? label.slice(group.length + 1).replace(/^[a-z](?=[a-z])/, (c) => c.toUpperCase()) : label);

  // The control a parameter gets (core/model/memmap.js controlKind): a list, a list of controller names, a
  // knob (typed values in the shown units), or a typed stored value.
  // row: the label of the layout row it is drawn in ("Knob 1": "Knob 1 Scene 1" reads "Scene 1" there)
  function control(p0, group, row) {
    const p = view(p0);
    const value = readParam(data(), p);
    const label = shortLabel(shortLabel(p.label, group), row);
    const kind = controlKind(p);
    let el;
    if (kind === 'switch') {
      el = switchField({ label, value, options: listOptions(p).slice(0, 2), readOnly: p.readOnly, title: plainIcons(p.help) || p.label, onChange: (v) => change(p0, v, el) });
    } else if (kind === 'select' || kind === 'cc') {
      const opts = (kind === 'cc' ? ccOptions(p) : listOptions(p)).map(([v, l]) => ({ value: v, label: l }));
      if (!opts.some((o) => o.value === value)) opts.push({ value, label: String(value) });
      el = selectField({ label, value, options: opts, readOnly: p.readOnly, onChange: (v) => change(p0, v, el) });
      el.title = plainIcons(p.help) || p.label;
    } else if (kind === 'number') {
      const { min, max } = paramRange(p);
      el = numberField({ label, value, min, max, readOnly: p.readOnly, format: p.format || p.unit ? (v) => formatParam(p, v) : null, onChange: (v) => change(p0, v, el) });
      el.title = plainIcons(p.help) || `${p.label}: ${min}-${max}`;
    } else {
      const { min, max } = paramRange(p);
      el = (kind === 'fader' ? fader : knob)({
        label, value, min, max, readOnly: p.readOnly, format: (v) => formatParam(p, v), onChange: (v) => change(p0, v, el), title: plainIcons(p.help) || p.label,
        parse: (text, cur) => parseParam(p, text, cur), scale: scaleOf(p0, p),
      });
    }
    shownControls.set(p0.key, el);
    shownAs.set(p0.key, { sig: sigOf(p, value), v: value, group, row });
    return p.readOnly ? el : mappable(el, p0);
  }

  /** A table row per parameter: label and description, a typed value, its reading and range. */
  function paramTable(ps) {
    return h('div.table-wrap', h('table.list.param-table',
      h('thead', h('tr', h('th', 'Byte'), h('th', 'Probable use'), h('th', 'Value'), h('th', 'Reads as'), h('th', 'Range'))),
      h('tbody', ps.map((p0) => {
        const p = view(p0);
        const { min, max } = paramRange(p);
        const shown = h('td.small');
        const show = (v) => { shown.textContent = p.format || p.options ? formatParam(p, v) : ''; };
        const inp = h('input', {
          type: 'number', min, max, value: readParam(data(), p),
          onchange: () => {
            const v = Math.max(min, Math.min(max, Math.round(Number(inp.value) || 0)));
            inp.value = v;
            show(v);
            change(p0, v);
          },
        });
        const v0 = readParam(data(), p);
        show(v0);
        inp.setValue = (v) => { inp.value = v; show(v); };
        shownControls.set(p0.key, inp);
        shownAs.set(p0.key, { sig: sigOf(p, v0), v: v0, table: true });
        if (!p.readOnly) mappable(inp, p0);
        return h('tr', h('td.mono', p.label), h('td.small', rich(p.help || '')), h('td', inp), shown, h('td.small.muted.mono', `${min}-${max}`));
      }))));
  }

  // Graphics a card draws from the data (groupInfo.draw, envelope, eq), redrawn after every change.
  const drawn = new Map(); // group -> {el, draw, holder}
  const patterns = new Map(); // group -> its pattern editor (refresh() after a change: the steps in use follow a length)
  function paint(name) {
    const d = drawn.get(name);
    if (!d) return;
    const el = d.draw({
      data: data(), params: obj.params, ctx: g.ctx, prev: d.el, g, // g: the device (opt-in use: e.g. the TR-8S's START); params: the whole object's, not only this card's
      set: (key, v) => {
        const p = paramByKey.get(key);
        if (!p) return;
        change(p, v);
        shownControls.get(key)?.setValue?.(readParam(data(), view(p))); // the card's control follows the graph
      },
    });
    if (el && el !== d.el) { clear(d.holder).append(el); d.el = el; }
  }

  // A value for the graphs: {v, min, max, text, label, format, readOnly}
  function valueOf(key) {
    const p0 = paramByKey.get(key);
    if (!p0) return null;
    const p = view(p0);
    const v = readParam(data(), p);
    const { min, max } = paramRange(p);
    return { v, min, max, text: formatParam(p, v), label: p.label, format: (x) => formatParam(p, x), readOnly: !!p.readOnly };
  }

  // Envelopes a card holds without a groupInfo.envelope (envgraph.js findEnvelopes: knobs labelled Attack and
  // Decay or Release, with Delay, Hold, Sustain, Sustain Time)
  const autoEnvelopes = (group, ps) => findEnvelopes(group, ps.map((p0) => {
    const p = view(p0);
    return { key: p.key, label: shortLabel(p.label, group), knob: !p.readOnly && ['knob', 'fader'].includes(controlKind(p)) };
  }));

  // groupInfo.envelope / groupInfo.eq (or the envelopes found in the card): one draw function for them all
  function graphsFor(name, ps, info) {
    // groupInfo.envelope may be a function of the card's parameters: (ps, data, ctx) -> spec | [spec] | false
    // (one group name used by several sections, e.g. the JV-2080's Pitch / Filter / Amplifier for each tone)
    let envSpec = info?.envelope;
    if (typeof envSpec === 'function') { try { envSpec = envSpec(ps, data(), g.ctx); } catch { envSpec = false; } }
    const envs = envSpec === false ? [] : envSpec ? [].concat(envSpec) : info?.pattern || info?.table ? [] : autoEnvelopes(name, ps);
    const eqs = info?.eq ? [].concat(info.eq) : [];
    if (!envs.length && !eqs.length) return null;
    return ({ prev, set }) => {
      const box = prev?.graphs ? prev : Object.assign(h('div.card-graphs'), { graphs: [] });
      const setOk = (key, v) => { const x = valueOf(key); if (x && !x.readOnly) set(key, v); };
      const els = [
        ...eqs.map((spec, i) => eqGraph({ spec, get: valueOf, set: setOk, prev: box.graphs[i] })),
        ...envs.map((spec, i) => envelopeGraph({ spec, get: valueOf, set: setOk, prev: box.graphs[eqs.length + i] })),
      ];
      if (!prev?.graphs) box.append(...els);
      box.graphs = els;
      return box;
    };
  }

  /** The numbered steps of a card (step-lanes.js), with those hidden now, or null. A lane with none shown is left out. */
  function stepsOf(p0, name, info) {
    const all = obj.params.filter((p) => !p.hidden && p.group === p0.group && p.section === p0.section);
    const byKey = new Map(all.map((p) => [p.key, p]));
    const found = findStepLanes(all.map((p) => ({ ...asView(p), hidden: false })), name, !!info?.steps);
    if (!found) return null;
    const lanes = found.lanes.map((l) => ({ ...l, params: l.params.map((p) => byKey.get(p.key)) })).filter((l) => l.params.some((p) => !asView(p).hidden));
    return lanes.length ? { ...found, lanes, used: new Set(lanes.flatMap((l) => l.params)) } : null;
  }

  function groupCard(name, ps, rows, wide) {
    const byKey = new Map(ps.map((p) => [p.key, p]));
    const info = obj.groupInfo?.[name];
    const draw = info?.draw || graphsFor(name, ps, info);
    let content;
    // numbered steps without a drawing of their own: the same step grid, under the card's other controls
    const found = info?.table || info?.pattern || info?.draw || info?.steps === false || (rows && !info?.steps) ? null : stepsOf(ps[0], name, info);
    const stepGrid = (model) => {
      const el = patternEditor({
        model,
        view: st.patternView[name],
        onView: (v) => { st.patternView[name] = v; },
        state: (st.patternState[name] ??= {}),
        read: (p) => readParam(data(), view(p)),
        write: (p, v) => change(p, v),
        format: (p, v) => formatParam(view(p), v),
        // a group's header controls read without the group's name ("Track 1 Seq Length" under Track 1: "Seq Length")
        header: (x, kind) => (x.header?.length ? h('div.params', x.header.map((p) => control(p, undefined, kind === 'group' ? x.label : undefined))) : null),
      });
      patterns.set(name, el);
      return el;
    };
    if (info?.table) content = paramTable(ps);
    else if (info?.pattern) content = stepGrid(info.pattern({ data: data(), params: obj.params, ctx: g.ctx }));
    else if (found) {
      wide = true;
      for (const l of found.lanes) gridLanes.push(l.params);
      hiddenSig = hiddenNow(); // (the grid shows its own hidden steps)
      const others = ps.filter((p) => !found.used.has(p));
      content = h('div.col', others.length ? h('div.params', others.map((p) => control(p, name))) : null,
        stepGrid(stepModel(ps, found, { steps: info?.steps || {}, value: (p) => readParam(data(), view(p)), view, group: name, all: obj.params, data })));
    }
    else if (rows) {
      // row labels longer than a number ("Sources", "Knob 1") get a column of their own width
      const words = rows.some((r) => String(r.label ?? '').length > 3);
      // rows of faders read as a panel: the row's name above it (the SHIFT row of a Nymphes), the faders in one line
      const faders = ps.some((p) => controlKind(view(p)) === 'fader');
      content = h('div.col.rows' + (faders ? '.fader-rows' : words ? '.word-labels' : ''), rows.map((r) => h('div.row.param-row', h('div.row-label', r.label),
        h('div.params', r.keys.map((k) => byKey.get(k)).filter(Boolean).map((p) => control(p, name, typeof r.label === 'string' ? r.label : undefined))))));
    } else content = h('div.params', ps.map((p) => control(p, name)));
    return h('div.card' + (wide || info?.wide ? '.wide' : ''), h('div.card-head', h('h2', name)),
      typeof info?.note === 'function' ? graphNote(name, info.note) : info?.note ? shortNote(info.note) : null,
      draw ? (() => { const holder = h('div.card-draw'); drawn.set(name, { el: null, draw, holder }); paint(name); return holder; })() : null,
      content);
  }

  /** A panel's note that depends on the values (groupInfo note as a function of the data), renewed after every change. */
  function graphNote(name, text) {
    const holder = h('div.small.muted'), id = `note:${name}`;
    drawn.set(id, { el: null, draw: ({ data: d }) => h('div', text(d)), holder });
    paint(id);
    return holder;
  }

  /** An envelope or EQ graph (groupInfo's envelope / eq) of a panel, redrawn after every change. id: its own name. */
  function graph(id, spec) {
    const holder = h('div.card-draw');
    drawn.set(id, { el: null, draw: graphsFor(id, [], spec), holder });
    paint(id);
    return holder;
  }

  function targetSelect() {
    const t = obj.target;
    if (!t) return null;
    const sel = h('select', {
      title: t.title || '',
      onchange: () => { panel?.settle?.(); t.set(sel.value); g.loadedKeys?.delete(obj.key); render(); if (g.connected) fetchObject(); },
    }, t.options(g.ctx).map(([v, l]) => h('option', { value: v, selected: String(v) === String(t.value()) }, l)));
    return h('label.row.target', h('span.muted', t.label), sel);
  }

  // The name as one text box (obj.nameField, generic/namefield.js): characters the device cannot use are left out as
  // they are typed, the length is the box's limit; Enter or leaving the box sets it and sends it.
  const nfs = [].concat(obj.nameField || []);
  const nf = nfs[0];
  // a name with `section` is drawn in that section's cards, one with `part` in the parts table (obj.multi.tab): the
  // page head has the others
  const headNames = nfs.filter((f) => f.section === undefined && !(f.part !== undefined && obj.multi?.tab));
  const sectionNames = (key) => (key === undefined ? [] : nfs.filter((f) => f.section === key));
  /** Cards of the name boxes drawn in a section: a card per `card` title, a row per name with the labels aligned. */
  function nameCards(key) {
    const list = sectionNames(key);
    const byCard = new Map();
    for (const f of list) { const c = f.card || 'Names'; if (!byCard.has(c)) byCard.set(c, []); byCard.get(c).push(f); }
    return [...byCard].map(([title, fs]) => h('div.card.name-card', h('div.card-head', h('h2', title)),
      h('table.list.name-table', h('tbody', fs.map((f) => h('tr', h('td.small', f.label || 'Name'), h('td', nameBox(f, nfs.indexOf(f), { bare: true }))))))));
  }
  const inNameField = (p) => nfs.some((f) => f.keys?.includes(p.key) || (!!f.group && p.group === f.group));
  function nameBox(nf, i, { bare = false } = {}) {
    const inp = nameInput(nf, nf.get(data()), (text) => {
      const before = data();
      const d = nf.set(Uint8Array.from(before), text);
      g.setObjectData(obj.key, d);
      const out = obj.notLive ? null : nf.send?.(d, g.ctx, before);
      if (out) send(out, `${obj.key}:name${i || ''}`);
      renderHead();
    }, { label: `${obj.label} ${(nf.label || 'name').toLowerCase()}` });
    return bare ? inp : h('label.name-field', h('span.muted', nf.label || 'Name'), inp);
  }

  function objBadge() {
    let b = null;
    try { b = obj.badge?.(g) || null; } catch { b = null; }
    if (!b) return null;
    const click = b.onclick ? () => { try { b.onclick(); } catch (err) { g.error(err, obj.label); } } : null;
    return h('span.obj-badge', { title: b.title || '', role: click ? 'button' : null, tabindex: click ? 0 : null, onclick: click,
      onkeydown: click ? (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); click(); } } : null,
      style: { marginLeft: '0.6em', verticalAlign: 'middle', cursor: click ? 'pointer' : '' } }, badge(b.text, b.kind || ''));
  }

  function renderHead() {
    const name = nf ? null : obj.name?.(data());
    // more than two name boxes (a combo and its parts) get a row of their own under the title and the buttons
    const ownRow = headNames.length > 2;
    const warned = typeof obj.warning === 'function' ? obj.warning(g.ctx) : obj.warning; // it may say that nothing goes live
    clear(head).append(h('div.row.obj-head',
      h('h1', obj.label, name ? h('span.obj-name', `  ${name}`) : null, objBadge()),
      ...(ownRow ? [] : headNames.map((f) => nameBox(f, nfs.indexOf(f)))),
      h('div.obj-actions',
      targetSelect(),
      canFetch(obj) ? h('button.btn.primary', gate(obj.needs, { onclick: fetchObject, title: `Read the ${obj.label.toLowerCase()} from the ${g.entry.model}` }), icon('download'), 'Get from device') : null,
      obj.sendAll ? h('button.btn', gate(obj.sendAll.needs ?? obj.needs, { onclick: sendWhole, title: obj.sendAll.title || '' }), obj.sendAll.label) : null,
      ...(obj.actions || []).filter((a) => !a.available || a.available(g)).map((a) => {
        const why = a.disabled?.(g) || null;
        return h('button.btn', gate(a.needs, { title: why || a.title || '', disabled: !!why, onclick: () => Promise.resolve(a.run(api)).catch((err) => g.error(err, a.label)) }), a.label);
      }),
      obj.toSyx ? h('button.btn', { onclick: exportSyx }, 'Export .syx') : null,
      obj.fromSyx ? h('button.btn', { onclick: importSyx }, 'Import .syx') : null,
      obj.init && obj.params?.length && !obj.readOnly && obj.mainlib !== false && g.host?.shell?.mainLibrary ? h('button.btn', { title: `Load a Head Library patch into this page (another model's through its translator), send it to the edit buffer or store it`, onclick: () => importFromMainLibrary(g, obj).catch((err) => g.error(err, 'Import from Head Library')) }, 'Import from Head Library...') : null)),
    ownRow ? h('div.row.obj-names', headNames.map((f) => nameBox(f, nfs.indexOf(f)))) : null,
    !loaded() && canFetch(obj)
      ? h('div.notice', g.loading.has(obj.key) ? `Reading the ${obj.label.toLowerCase()} from the ${g.entry.model}...`
        : `Default values shown. Get from device reads the ${obj.label.toLowerCase()}${obj.notLive || warned ? '' : '; changes are sent as you make them'}.`)
      : null,
    warned ? h('div.notice.warn', h('b', 'Note: '), warned) : null,
    openChoicesNotice(g, obj), // a Head Library translation left choices for later (views/choices.js)
    obj.needs && g.cannot?.(obj.needs) ? h('div.notice.warn', `${g.cannot(obj.needs)} Changes made here are kept in the editor; what the connection carries is still sent.`) : null,
    obj.note ? shortNote(typeof obj.note === 'function' ? obj.note(g.ctx, g) : obj.note) : null);
  }

  // Sections (tones, parts, keys...): params carry `section`; one section is shown at a time. A gallery
  // with `after` is a tab of its own after that section (the DX voice: Voice, Algorithm, OP1...).
  const tabGalleries = (obj.galleries || []).filter((x) => x.after !== undefined);
  const sections = obj.sections ? obj.sections.flatMap((x) => [x, ...tabGalleries.filter((gal) => gal.after === x.key).map((gal) => ({ key: `gallery:${gal.key}`, label: gal.page, gallery: gal }))]) : null;
  const galleryTab = () => sections?.find((x) => x.key === st.section)?.gallery || null;
  // A section with nothing to draw for the data now (every parameter hidden, or only in groups the layout leaves out, or
  // only the name's characters) is left out of the tabs and the list (row 74, the user: "we should not show these as
  // options"); a gallery tab and the kit's tab always have something. render() draws exactly these parameters.
  const layoutGroups = obj.layout ? new Set(obj.layout.map((l) => l.group)) : null;
  function drawable(p, d) {
    if (p.hidden || inNameField(p) || (layoutGroups && !layoutGroups.has(p.group))) return false;
    if (!p.dynamic) return true;
    try { return !p.dynamic(d, g.ctx).hidden; } catch { return true; }
  }
  /** The sections that draw something for the data now (every section when none does), in their order. */
  function sectionsShown() {
    if (!sections) return null;
    const d = data();
    const has = new Set();
    for (const p of obj.params || []) {
      if (p.section !== undefined && has.has(p.section)) continue;
      if (!drawable(p, d)) continue;
      if (p.section === undefined) return sections; // drawn in every section
      has.add(p.section);
    }
    const list = sections.filter((x) => (x.gallery && (x.gallery.shown?.(d) ?? true)) || x.key === obj.kit?.section || x.key === obj.multi?.tab || has.has(x.key) || sectionNames(x.key).length);
    return list.length ? list : sections;
  }
  const sectionsSig = () => (sections && !panel ? sectionsShown().map((x) => x.key).join('\n') : '');
  let shownSectionsSig = '';
  /** The section shown is one of the list: else the nearest one that is (the one before on a tie). */
  function settleSection(list) {
    if (list.some((x) => x.key === st.section)) return;
    const at = sections.findIndex((x) => x.key === st.section);
    const keys = new Set(list.map((x) => x.key));
    for (let dist = 1; at >= 0 && dist < sections.length; dist++) {
      for (const i of [at - dist, at + dist]) if (sections[i] && keys.has(sections[i].key)) { st.section = sections[i].key; return; }
    }
    st.section = list[0].key;
  }
  // up to 12 sections (obj.maxTabs: another number): Web Awesome tabs (made once, then only the active tab changes;
  // made again when the sections shown change); more: a list. Tabs or list go by the object's number of sections, so a
  // value change never swaps them.
  let tabs = null;
  let tabsSig = '';
  function sectionBar(list = sections) {
    if (!sections) return null;
    const pick = (key) => { if (key === st.section) return; st.section = key; render(); };
    const title = leftOutTitle(list);
    if (sections.length > (obj.maxTabs ?? 12)) {
      const sel = h('select', { onchange: () => pick(sel.value) }, list.map((x) => h('option', { value: x.key, selected: x.key === st.section }, x.label)));
      return h('div.row.section-bar', { title: title || null }, h('span.muted', obj.sectionLabel || 'Section'), sel);
    }
    const sig = list.map((x) => x.key).join('\n');
    if (!tabs || sig !== tabsSig) {
      tabsSig = sig;
      tabs = h('wa-tab-group.section-tabs', { active: st.section, 'aria-label': obj.sectionLabel || 'Sections' },
        list.map((x) => h('wa-tab', { panel: x.key }, x.label)));
      const own = tabs;
      tabs.addEventListener('wa-tab-show', (ev) => { if (ev.target === own && ev.detail?.name) pick(ev.detail.name); });
    } else if (tabs.getAttribute('active') !== st.section) tabs.setAttribute('active', st.section);
    if (title) tabs.setAttribute('title', title); else tabs.removeAttribute('title');
    return tabs;
  }
  // the bar's tooltip: the sections left out, and why (the definition's emptySection texts of the first few)
  function leftOutTitle(list) {
    const left = sections.filter((x) => !list.includes(x));
    if (!left.length) return '';
    const names = left.slice(0, 12).map((x) => x.label).join(', ') + (left.length > 12 ? ` and ${left.length - 12} more` : '');
    const d = data();
    const why = [...new Set(left.slice(0, 3).map((x) => { try { return obj.emptySection?.(x.key, d) || ''; } catch { return ''; } }).filter(Boolean))];
    return [`Not listed: ${names} (nothing in them applies to the current settings).`, ...why].join('\n');
  }

  function render() {
    panel?.sync?.();
    renderHead();
    drawn.clear();
    patterns.clear();
    gridLanes.length = 0;
    shownControls.clear();
    shownAs.clear();
    if (panel) {
      hiddenSig = hiddenNow();
      panel.render(clear(body), barEl);
      return;
    }
    // the sections with something to draw: the one shown moves to the nearest of them when it has nothing now
    const shownSections = sectionsShown();
    if (shownSections) settleSection(shownSections);
    shownSectionsSig = shownSections ? shownSections.map((x) => x.key).join('\n') : '';
    hiddenSig = hiddenNow();
    clear(body);
    // obj.kit: the drum map as one table (views/kit.js), its own map switch instead of the section tabs; with
    // kit.section (opt-in) the table is that section's tab and the other sections keep their cards
    if (obj.kit && (!obj.kit.section || st.section === obj.kit.section)) {
      if (obj.kit.section) { const kb = sectionBar(shownSections); if (kb && kb.parentNode !== barEl) clear(barEl).append(kb); } else clear(barEl);
      body.append(kitView({ g, obj, st, data, view, change, api }));
      if (obj.slots) renderSlots();
      return;
    }
    const bar = sectionBar(shownSections);
    if (bar && bar.parentNode !== barEl) clear(barEl).append(bar);
    // obj.multi.tab: the parts table (views/multi.js) is that section's tab, the page opens on it (row 78)
    if (parts && st.section === obj.multi.tab) {
      body.append(...parts.panel());
      if (obj.slots) renderSlots();
      return;
    }
    const gal = galleryTab();
    if (gal) {
      body.append(h('div.sub', galleryNote(g, obj, gal)), galleryGrid(g, obj, gal) || h('div.notice.bad', `No parameter ${gal.param} in ${obj.label}.`));
      if (obj.slots) renderSlots();
      return;
    }
    const groups = new Map();
    const d = data();
    for (const p of obj.params) {
      if (p.hidden || (p.dynamic && p.dynamic(d, g.ctx).hidden)) continue;
      if (sections && p.section !== undefined && p.section !== st.section) continue;
      if (inNameField(p)) continue; // the name's characters are the text box in the page head
      if (!groups.has(p.group)) groups.set(p.group, []);
      groups.get(p.group).push(p);
    }
    const layout = obj.layout || [...groups.keys()].map((group) => ({ group }));
    const cards = layout.map((l) => (groups.get(l.group) ? groupCard(l.group, groups.get(l.group), l.rows, l.wide) : null)).filter(Boolean);
    cards.push(...nameCards(sections ? st.section : undefined));
    // only when no section has anything to draw (the others are left out of the section list)
    if (!cards.length && sections) body.append(h('div.notice', obj.emptySection?.(st.section, d) || 'Nothing in this section applies to the current settings.'));
    body.append(h('div.grid.cols-' + (obj.cols || 3), cards));
    if (obj.slots) renderSlots();
  }

  // sendAll.question (opt-in): a send that writes into the unit's memory asks first
  async function sendWhole() {
    panel?.settle?.();
    const q = obj.sendAll.question?.(data(), g.ctx);
    if (q && !(await confirmDialog(obj.sendAll.label, q, obj.sendAll.label, true))) return;
    send(obj.sendAll.build(data(), g.ctx));
    panel?.sent?.();
    renderHead(); // a warning can depend on what was sent (DEQ7: the memory it plays)
  }

  // ------------------------------------------------------------ files
  function exportSyx() {
    panel?.settle?.();
    const bytes = obj.toSyx(data(), g.ctx);
    downloadBlob(syxBytes(bytes), `${safeFileName(`${g.entry.model} ${obj.name?.(data()) || obj.label}`)}.syx`, 'application/octet-stream');
  }

  async function importSyx() {
    const files = await pickFiles('.syx,.mid', false);
    if (!files?.length) return;
    const msgs = sysexMessages(new Uint8Array(await files[0].arrayBuffer())); // .syx or a MIDI file
    const d = obj.fromSyx(msgs);
    if (!d) { toast(`No ${obj.label.toLowerCase()} found in that file.`, 'warn'); return; }
    g.setObjectData(obj.key, d);
    toast('Loaded into the editor. Use the send button to put it on the device.', 'info');
  }

  // ------------------------------------------------------------ slots
  function renderSlots() {
    const s = obj.slots;
    const banks = typeof s.banks === 'function' ? s.banks(g.ctx) : s.banks;
    const bankSel = h('select', { onchange: () => { st.bank = Number(bankSel.value); renderSlots(); autoNames(); } },
      banks.map(([v, l]) => h('option', { value: v, selected: v === st.bank }, l)));
    const names = bankNames(g, obj, st.bank);
    const count = typeof s.count === 'function' ? s.count(st.bank, g.ctx) : s.count;
    const writable = s.store && s.writable?.(st.bank, g.ctx) !== false;
    const rows = [];
    for (let i = 0; i < count; i++) {
      // a name remembered from an earlier session, not read from the device again yet
      const old = !names.fixed && g.nameUnconfirmed?.(obj.key, st.bank, i);
      rows.push(h('tr',
        h('td.mono.muted', s.slotLabel ? s.slotLabel(st.bank, i) : String(i + 1)),
        h('td.small' + (old ? '.muted' : ''), old ? { title: 'Remembered from the last time; not read from the device again yet' } : {}, names.get(i) ?? ''),
        h('td.row.slot-btns',
          s.recall || s.play ? h('button.btn.small', gate(s.recallNeeds, { title: 'Select this slot on the device', onclick: () => playSlot(i) }), 'Play') : null,
          s.fetch && s.readable?.(st.bank, g.ctx) !== false ? h('button.btn.small', gate(slotNeeds(), { title: 'Read this slot into the editor', onclick: () => loadSlot(i) }), 'Edit') : null,
          writable ? h('button.btn.small', gate(s.storeNeeds ?? slotNeeds(), { title: 'Save the editor contents into this slot', onclick: () => storeSlot(i) }), 'Store') : null)));
    }
    const note = typeof s.note === 'function' ? s.note(st.bank, g.ctx) : s.note;
    // names still on their way (read in the background when the device connected)
    const pending = (s.autoNames || []).includes(st.bank) && (names.get(count - 1) == null || !!g.namesPending?.(obj.key, st.bank));
    const reading = pending && g.loadingStandard ? h('div.small.c-info', 'Reading names from the device...') : null;
    // a names read in the background (generic/namesjob.js): its progress here, with Stop, when it is this bank's
    const job = g.namesJob || null;
    const mine = job && job.key === obj.key && job.bank === st.bank;
    const progress = mine ? h('div.row.small.c-info.names-job',
      h('span.grow', { title: job.bySlot ? 'Read one by one, so the pages\' own reads go in between' : 'Read as one dump of the bank' },
        job.stopped ? 'Stopping...' : `Reading names ${job.n}/${job.total}`),
      h('button.btn.small', { disabled: job.stopped, title: 'Stop reading names (the names read so far are kept)', onclick: () => job.stop() }, 'Stop')) : null;
    clear(slotsEl).append(h('div.card.slots',
      h('div.card-head', h('h2', s.label || 'Memory'), bankSel),
      note ? shortNote(note) : null,
      reading,
      progress,
      canScan(obj, st.bank, g.ctx) && !mine
        ? h('button.btn.small', gate(slotNeeds(), { onclick: scanNames, disabled: !!job, title: job ? `Wait: names of ${job.label} are being read` : 'Read every name in this bank' }), 'Read names')
        : null,
      h('div.table-wrap.slot-table', h('table.list', h('tbody', rows)))));
  }

  async function playSlot(i) {
    const s = obj.slots;
    if (!s.play) { send(s.recall(st.bank, i, g.ctx)); return; }
    try { g.setBusy(1, `Selecting ${s.slotLabel?.(st.bank, i) ?? i + 1}`); await s.play(api, st.bank, i); } catch (err) { g.error(err, 'Play'); } finally { g.setBusy(0); }
  }

  // The name a slot gets after Edit or Store: slots.name, else the object's own name (obj.name, the name box). Data that
  // holds no name (an object of panel values: the opsix's Panel) leaves the name read from the device as it was (row 74:
  // Edit blanked it, in the list and in the program lists that show it).
  function nameSlot(i, d) {
    if (bankNames(g, obj, st.bank).fixed) return;
    const s = obj.slots;
    if (s.name) { g.setSlotName(obj.key, st.bank, i, s.name(d) ?? ''); return; }
    let name = '';
    try { name = String(obj.name?.(d) ?? nf?.get(d) ?? ''); } catch { name = ''; }
    if (name.trim()) g.setSlotName(obj.key, st.bank, i, name);
  }

  async function loadSlot(i) {
    panel?.settle?.();
    try {
      g.setBusy(1, `Reading ${obj.slots.slotLabel?.(st.bank, i) ?? i + 1}`);
      const d = await obj.slots.fetch(api, st.bank, i);
      nameSlot(i, d);
      g.setObjectData(obj.key, d);
    } catch (err) { g.error(err, 'Read slot'); } finally { g.setBusy(0); }
  }

  // Read names: the bank in the background (generic/namesjob.js), as one dump when it has one (the quickest); the page
  // and other pages go on meanwhile
  async function scanNames() {
    const bank = st.bank;
    const note = obj.slots.scanNote?.(bank, g.ctx);
    if (note && !(await confirmDialog('Read names', note, 'Read names'))) return;
    readThisSession(g, obj.key, bank).clear(); // asked for: every slot again
    startNamesJob(g, obj, bank, { bySlot: false });
  }

  async function storeSlot(i) {
    panel?.settle?.();
    const label = obj.slots.slotLabel?.(st.bank, i) ?? String(i + 1);
    const q = obj.slots.storeQuestion?.(st.bank, i, g.ctx, data()) || `Store the editor contents into ${label}? This replaces what is there.`;
    if (!(await confirmDialog('Store', q, 'Store', true))) return;
    const bank = st.bank, sent = Uint8Array.from(data()), put = () => send(obj.slots.store(bank, i, g.ctx, sent));
    put();
    if (obj.slots.stored) { // a unit that may lose a store: read back (storecheck.js)
      g.setBusy(1, `Checking ${label}`);
      const kept = await checkStored(g, obj, bank, i, sent, put).finally(() => g.setBusy(0));
      if (!kept) { toast(notStored(g.entry.model, label, kept), 'warn', 8000); return; }
    }
    if (st.bank === bank) nameSlot(i, sent);
    toast(`Stored into ${label}`, 'good', 1500);
  }

  // slots.namesOnOpen (on by default where the names come from a dump or a name-only read: namesjob.js autoNamesOn):
  // the bank shown has its names read the first time it is shown in this session (when none were read or remembered
  // names wait to be confirmed); one bank at a time, in the background (a bank shown while another is read waits for it)
  function autoNames() {
    const s = obj.slots;
    if (!alive || !autoNamesOn(s, st.bank) || g.namesJob || !g.connected || g.loadingStandard || g.job || (g.can && !g.can(slotNeeds())) || !canScan(obj, st.bank, g.ctx)) return;
    const names = bankNames(g, obj, st.bank);
    if (names.fixed) return;
    const count = typeof s.count === 'function' ? s.count(st.bank, g.ctx) : s.count;
    if (names.get(count - 1) != null && !g.namesPending?.(obj.key, st.bank)) return;
    const done = (g.namesOpened ??= new Set());
    const key = `${obj.key}:${st.bank}`;
    if (done.has(key)) return;
    done.add(key);
    startNamesJob(g, obj, st.bank, { auto: true });
  }

  // read what this page shows: now, or once the reads started when the device connected are done
  let alive = true;
  const openReads = () => {
    if (!alive || g.job) return; // a dump in the background: no reads until it is done
    if (g.can && !g.can(obj.needs)) return; // the connection cannot read it (def.link)
    if (!loaded() && canFetch(obj) && g.connected && !g.loading.has(obj.key) && params.autoFetch !== false && obj.fetchOnOpen !== false) fetchObject().then(() => alive && autoNames());
    else autoNames();
  };
  // the page first, then its reads (row 78, the user on the microX's Drum kits page: "I clicked and it looked like it
  // didn't respond. Can we render the page, then do the background queries"): they start once it is on the screen
  const afterPaint = (f) => {
    const later = () => { st.readsTimer = setTimeout(f, 0); };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(later); else later();
  };
  // a page body of the definition's own (obj.panel)
  const panel = obj.panel?.({ g, obj, st, data, view, control, groupCard, graph, write, shown, render, send, api, fetch: fetchObject, sendWhole, params: paramByKey,
    slots: () => { renderSlots(); autoNames(); return slotsEl; } }) || null;
  render();
  // a definition's kept state is put back first (def.restore, module.js): it may hold what this page shows
  if (g.restoring) offs.push(g.on('restored', () => (g.loadingStandard ? offs.push(g.on('standard-loaded', openReads)) : openReads())));
  else if (g.loadingStandard) offs.push(g.on('standard-loaded', openReads));
  else afterPaint(openReads);
  return { destroy() { panel?.settle?.(); alive = false; clearTimeout(st.jobTimer); clearTimeout(st.readsTimer); for (const off of offs) off?.(); } };
}
