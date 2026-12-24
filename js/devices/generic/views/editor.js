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
//   params: [...]                        see core/model/memmap.js; plus send(v, ctx, data) -> message(s),
//                                        keepNext: true (this control and the next one read as one, e.g. a
//                                        destination and its depth: they stay on one line of the card)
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
//     memory: true | false               true: the send always writes what the unit keeps, and a question here would
//                                        be wrong (the label and title say it: "Write this kit into the X"); false:
//                                        edit buffer only, nothing is kept. Every sound object (toCommon) states one of
//                                        question, memory: true, memory: false (tests/audition-audit.test.js). The Head
//                                        Library's Audition never makes a send that writes memory, and library sends
//                                        ask first (generic/sendto.js)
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
import { knob, fader, selectField, numberField, switchField, offOnPair, cellSpan, listSpan, textWidth } from '../../../core/ui/controls.js';
import { packCards } from '../../../core/ui/pack.js';
import { patternEditor } from '../../../core/ui/stepgrid.js';
import { findStepLanes, stepModel } from '../step-lanes.js';
import { envelopeGraph, findEnvelopes } from '../../../core/ui/envgraph.js';
import { eqGraph } from '../../../core/ui/eqgraph.js';
import { readParam, writeShown, paramRange, formatParam, parseParam, paramScale, controlKind, listOptions, ccOptions, shownNumber } from '../../../core/model/memmap.js';
import { sysexMessages } from '../../../core/midi/smf.js';
import { sendOut, isEcho, objectApi, loadObject, canFetch, bankNames, canScan, askedRead } from '../objects.js';
import { editState, look, noteChange, noteTold, noteSent, noteLost, stepBack, stepOn, isChanged, sameBytes, chip as stateChip } from '../edits.js';
import { changeMessages } from '../generator.js';
import { auditionRefusal } from '../sendto.js';
import { checkStored, notStored } from '../storecheck.js';
import { startNamesJob, autoNamesOn, readThisSession } from '../namesjob.js';
import { importFromMainLibrary } from './mainlib-pick.js';
import { openChoicesNotice } from './choices.js';
import { galleryGrid, galleryNote } from './gallery.js';
import { kitView } from './kit.js';
import { nameInput } from '../namefield.js';
import { multiParts } from './multi.js';
import { syxBytes } from '../fulldump.js';
import { rescanButton } from '../../../core/ui/ports.js';
import { setupItems } from '../unit-setup.js';
import { canFindDevice } from '../../identify.js';

export function editorView(root, g, params = {}, obj) {
  const st = { bank: obj.slots?.banks?.[0]?.[0] ?? 0, section: obj.sections?.[0]?.key, patternView: {}, patternState: {} };
  g.activeObject = obj.key; // mapped controllers (MIDI inputs) change the page shown last first
  const data = () => g.objectData[obj.key] || (g.objectData[obj.key] = obj.init());
  const loaded = () => !!g.loadedKeys?.has(obj.key);
  // undo and redo steps, the sound as read and what the unit holds (edits.js); null: this object keeps none
  const E = editState(g, obj, data(), { fresh: !loaded() });
  const stick = h('div.obj-stick'); // the head row (title, names, actions): stays at the top of the view while the page scrolls
  const head = h('div.obj-top'); // what scrolls away under it: notices and the note
  const barEl = h('div.obj-bar'); // the section tabs: kept across renders, so keyboard focus stays on them; they stay under the head row
  const body = h('div');
  const slotsEl = h('div.slots-col'); // as tall as the page body, so the slot list in it can stay in view (css: .slots)
  root.append(stick, head, obj.panel ? h('div', barEl, body) : obj.slots ? h('div.row.editor-split', h('div.grow', barEl, body), slotsEl) : h('div', barEl, body));

  // Where the person was on this page: the section and the bank are kept between sessions (the device's settings), the
  // scroll position for this session (g.viewState). Only the person's own picks are stored.
  const keptView = () => ({ ...(g.host?.device?.value?.views?.[obj.key] || {}), ...(g.viewState?.[obj.key] || {}) });
  const keepView = (patch, stored = true) => {
    const mem = (g.viewState ??= {});
    mem[obj.key] = { ...(mem[obj.key] || {}), ...patch };
    if (stored) g.host?.device?.update?.({ views: { [obj.key]: patch } });
  };

  const send = (out, key) => { st.wholeSent = false; sendOut(g, out, key); };
  const api = objectApi(g, obj, { refresh: () => render() });
  // obj.multi.tab: the parts table as a tab of this page (views/multi.js multiParts); a part's name opens its section
  const parts = obj.multi?.tab ? multiParts(g, obj, { render: () => render(), openPart: (i) => { st.section = obj.multi.section(i); keepView({ section: st.section }); render(); } }) : null;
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
      if (st.failed?.kind === 'read') redrawHead(); // "Try again": the banner says that the read runs
      await askedRead(g, () => loadObject(g, obj, api)); // (the names read in the background waits: objects.js)
      if (st.failed?.kind === 'read') fail(null);
      toast(`${obj.label} received`, 'good', 1500);
    } catch (err) {
      g.loading.delete(obj.key); // before the head is drawn again: it says "Reading ..." while the key is there
      const drawn = !err?.cancelled && fail({ kind: 'read', what: `Read ${obj.label}`, text: errorText(err), retry: fetchObject });
      if (!drawn) redrawHead();
      g.error(err, `Read ${obj.label}`);
    } finally { g.loading.delete(obj.key); g.setBusy(0); }
  }

  // A read or send of this page that failed stays in the page head until the next good one (the corner message may
  // come while the person looks at the unit): what failed, the next steps as buttons, what to check behind "More".
  // A failed read goes with the next good read; a failed send with the next good send. A new page starts without it.
  const errorText = (err) => String(err?.message || err);
  const sentence = (s) => (/[.!?]$/.test(String(s).trim()) ? String(s).trim() : `${String(s).trim()}.`);
  const sameFail = (f) => !!st.failed && !!f && st.failed.what === f.what && st.failed.text === f.text;
  function fail(f) {
    if (sameFail(f) || (!f && !st.failed)) return false;
    const readAgain = !f && st.failed?.kind === 'read';
    st.failed = f;
    st.failedOn = f ? g.objectData[obj.key] : null; // the data the page held when it failed
    const drawn = redrawHead();
    if (readAgain && obj.slots) autoNames(); // the read works again: the names read that waited for it
    return drawn;
  }
  // The head drawn again: a keyboard user who pressed one of the banner's buttons stays on it, or on "Get from
  // device" once the banner is gone.
  function redrawHead() {
    if (!alive) return false;
    const at = typeof document !== 'undefined' ? document.activeElement : null;
    const inBanner = !!at?.closest?.('.obj-error');
    const label = inBanner ? at.textContent : null;
    renderHead();
    if (inBanner) {
      const buttons = [...(head.querySelectorAll?.('.obj-error button') || [])];
      (buttons.find((b) => b.textContent === label) || buttons[0] || stick.querySelector?.('.obj-actions .btn.primary'))?.focus?.();
    }
    return true;
  }
  function failedBanner() {
    const f = st.failed;
    if (!f) return null;
    const model = g.entry.model;
    const connect = g.pages?.[0];
    const tr = g.transport;
    const required = setupItems(g.def).filter((x) => x.required);
    const canFind = !g.demo && !!connect && tr?.supported !== false && canFindDevice(g.entry, g.def);
    return h('div.notice.bad.col.obj-error', { role: 'alert' },
      h('div', h('b', `${f.what} failed. `), sentence(f.text)),
      h('div.row.obj-error-actions',
        f.retry ? h('button.btn.small.primary', { title: `${f.what} again`, onclick: () => f.retry() }, 'Try again') : null,
        connect ? h('button.btn.small', { title: 'Go to the Connect page: the MIDI ports and the SysEx device ID', onclick: () => g.nav(connect.key) }, 'Open Connect') : null,
        canFind ? h('button.btn.small', { title: `Go to the Connect page and ask each MIDI port for the ${model}. Only read requests are sent.`, onclick: () => g.nav(connect.key, { find: true }) }, `Find the ${model}`)
          : g.demo ? null : rescanButton({ transport: tr }),
        f.kind === 'read' && g.loading.has(obj.key) ? h('span.small.muted', { role: 'status' }, 'Reading again...') : null),
      h('details.note-more.small', h('summary', 'What to check.'),
        h('ul',
          required.map((x) => h('li', 'Set on the unit: ', h('b', x.name), ` ${sentence(x.value)}`)),
          g.def?.deviceId === false ? null : h('li', `SysEx device ID in use: ${g.deviceId}.`),
          h('li', `Input port in use: ${tr?.input?.name || 'none'}.`),
          h('li', `Output port in use: ${tr?.output?.name || 'none'}.`))));
  }

  const offs = [
    g.on('object', (key) => {
      if (key !== obj.key) return;
      // what a failed read left in the page head goes once the page is loaded another way (Edit from the list, a file,
      // the Head Library): new data, not a changed value and not a typed name
      if (st.failed?.kind === 'read' && !st.naming && g.objectData[obj.key] !== st.failedOn) fail(null);
      arrive();
    }),
    g.on('names', (key) => { if (key === obj.key && obj.slots) renderSlots(); if (obj.namesFrom?.includes(key)) render(); }),
    g.on('refresh', () => render()),
    g.on('badge', (key) => { if (key === obj.key && obj.badge) renderHead(); }),
    // an error of this page that its head shows (failedBanner): the corner message then goes by itself, and the same
    // failure again (a knob turned with no port selected) gives no second message
    g.on('error', (ev) => {
      if (!alive) return;
      if (ev.context === 'Send') {
        const f = { kind: 'send', what: 'Send', text: errorText(ev.err), retry: st.wholeSent && obj.sendAll ? sendWhole : null };
        ev.quiet = sameFail(f);
        fail(f);
        if (E) { noteLost(E); paintState(); } // (the unit may not hold what the editor shows)
      }
      if (st.failed && st.failed.text === errorText(ev.err)) ev.banner = true;
    }),
    g.on('send-ok', () => { if (st.failed?.kind === 'send') fail(null); }),
    // the reads made when the ports were selected: this page's read is among those without a reply, or it came
    g.on('standard-loaded', (failed) => {
      if (failed?.includes(obj.label)) fail({ kind: 'read', what: `Read ${obj.label}`, text: `No reply from the ${g.entry.model}.`, retry: fetchObject });
      else if (st.failed?.kind === 'read' && loaded()) fail(null);
    }),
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
      if (next) { panel?.received?.(); g.objectData[obj.key] = Uint8Array.from(next); if (E) noteChange(E, g.objectData[obj.key], 'unit', true); arrive(); }
    };
    g.client.on('unsolicited', onMsg);
    offs.push(() => g.client.off?.('unsolicited', onMsg));
  }

  // Values that arrive (a read, a slot, a file, a change made on the unit): the page is drawn again, and each knob and
  // fader that was shown moves from the value it had to the new one in a short time (css .k-move), so the eye sees
  // what changed. Not in a burst: a knob turned on the unit sends many values a second, each is shown at once.
  let arriving = null; // key -> the value shown before, while the page is drawn again for arrived values
  let arrivedAt = -1e9;
  const landing = []; // [key, control]: built at the value it had, to move once the page is on the screen
  function arrive() {
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    const calm = typeof requestAnimationFrame === 'function' && typeof document !== 'undefined' && !document.hidden && !panel && now - arrivedAt > 400 && shownAs.size > 0;
    arrivedAt = now;
    landing.length = 0;
    if (!calm) { render(); return; }
    arriving = new Map();
    for (const [key, was] of shownAs) if (!was.table) arriving.set(key, was.v);
    try { render(); } finally { arriving = null; }
    if (!landing.length) return;
    const list = landing.splice(0);
    // one frame with the values as they were, then the move (an element that is new has nothing to move from)
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!alive) return;
      const d = data();
      for (const [key, el] of list) {
        const p0 = paramByKey.get(key);
        if (!p0 || shownControls.get(key) !== el) continue;
        try { el.setValue(readParam(d, view(p0))); } catch { /* the parameter went with a later change */ }
      }
    }));
  }

  function change(p, v, ctl) {
    if (panel?.change) panel.change(p, v, ctl);
    else if (write(p, v)) shown(p, ctl);
  }
  /** Set a parameter and send it (quiet: not sent); false when the value is the one it has. */
  function write(p, v, quiet = false) {
    const d = data();
    if (!writeShown(d, p, v, g.ctx)) return false;
    if (quiet) { edited(p.key, false); return true; }
    const value = readParam(d, p);
    const out = p.send ? p.send(value, g.ctx, d) : obj.sendParam?.(p, value, d, g.ctx);
    if (out) send(out, out.sendKey === undefined ? `${obj.key}:${p.sendKey || p.key}` : out.sendKey);
    edited(p.key, !!out && !!g.connected);
    return true;
  }
  /** The page after parameter p was changed with control ctl. */
  function shown(p, ctl) {
    ctl?.setState?.(null);
    const said = p.after?.(data(), readParam(data(), p), g.ctx);
    if (said) toast(said, 'info');
    if (p.relayout || p.after || shownSetChanged() || !follow(p.key)) {
      // the page is drawn again: a control changed by keyboard keeps the focus
      const at = typeof document !== 'undefined' ? document.activeElement : null;
      const focused = !!ctl && !!at && (ctl === at || !!ctl.contains?.(at));
      render();
      if (focused) { const next = shownControls.get(p.key); (next?.matches?.('[tabindex]') ? next : next?.querySelector?.('[tabindex], select, input, button'))?.focus?.(); }
    } else { renderHead(); for (const name of drawn.keys()) paint(name); for (const el of patterns.values()) el.refresh?.(); }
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
        const at = typeof document !== 'undefined' ? document.activeElement : null;
        const held = !!at && (el === at || !!el.contains?.(at)); // the person types in it, or it has the focus
        const typed = held ? el.typed?.() ?? null : null;
        const next = control(p0, was.group, was.row);
        const on = el.parentNode?.classList;
        if (!on?.contains('pgrid') && !on?.contains('pair')) next.fill?.(); // (a wrapping row: the list whole, cells())
        el.replaceWith(next);
        if (on?.contains('pair')) fitPair(next.parentNode); // (the pair is as wide as its two controls are now)
        if (typed && next.retype) next.retype(typed); else if (held) focusIn(next)?.focus?.({ preventScroll: true });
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

  // The control grid (css .pgrid): a control takes as many columns as its widest text needs. Two for a knob, a number
  // or a list of short words; more for longer choices; one more when its name does not fit the cell in three lines or
  // has a word wider than the cell (css shows three lines of a name).
  // Worked out once for a parameter whose looks do not change (the same in every drawing of the page).
  const cellOf = new WeakMap(); // definition parameter -> {span, zero, cw}
  // the least width of a column where a control stands (css --cell): 28 px in the rows of a card, else 36 px (32 compact)
  const columnWidth = (inRow) => (inRow ? 28 : typeof document !== 'undefined' && document.documentElement?.dataset?.density === 'compact' ? 32 : 36);
  const fitSpan = (span, label, cw) => {
    if (span >= 7) return 7;
    const room = (cw + 8) * span - 8; // the least width of the cell: its columns and the gaps of 8 px between them
    let lines = 1, x = 0;
    for (const word of String(label).split(/\s+/)) {
      const w = textWidth(word);
      if (w > room) return span + 1;
      if (x && x + 4.6 + w > room) { lines++; x = w; } else x += (x ? 4.6 : 0) + w;
    }
    return lines > 3 ? span + 1 : span;
  };
  // What a shown value says of its side of zero: -1 ("-12", "L64"), 0 ("0", "C", "Center") or 1 ("+12", "R63")
  const sideOf = (text) => {
    const t = String(text ?? '').trim();
    const s = shownNumber(t);
    if (!s) return /^(c|ctr|center|centre|mid|middle)$/i.test(t) ? 0 : NaN;
    if (/^(l|left)$/i.test(s.pre) || s.unit === 'l') return s.n ? -1 : 0;
    if (/^(r|right)$/i.test(s.pre) || s.unit === 'r') return s.n ? 1 : 0;
    return s.pre && !/^[<>(]*$/.test(s.pre) ? NaN : Math.sign(s.n);
  };
  // A knob's cell: wider when its values are long texts. zero: the stored value its arc starts from, where the range is
  // stored from 0 up but reads from below zero to above it with zero near the middle ("-63" ... "+63", "L64" ... "R63"):
  // the definition's own (center), else found from the shown texts. A level that reads "-INF" ... "+6 dB" starts at its
  // lowest value as before.
  function knobCell(p, min, max, cw) {
    const fmt = (v) => { try { return String(formatParam(p, v)); } catch { return ''; } };
    const lo = fmt(min), hi = fmt(max);
    const span = Math.min(4, cellSpan(Math.max(textWidth(lo), textWidth(hi), textWidth(fmt(Math.round((min + max) / 2)))) * 0.93 + 14, cw));
    let zero;
    if (typeof p.center === 'number') zero = p.center;
    else if (min >= 0 && max - min >= 2 && sideOf(lo) < 0 && sideOf(hi) > 0) {
      let a = min, b = max; // a reads below zero, b does not
      for (let i = 0; i < 48 && b - a > 1; i++) {
        const m = Math.floor((a + b) / 2), s = sideOf(fmt(m));
        if (Number.isNaN(s)) { b = -1; break; }
        if (s < 0) a = m; else b = m;
      }
      const at = (b - min) / (max - min);
      if (b >= 0 && sideOf(fmt(b)) === 0 && at >= 0.3 && at <= 0.7) zero = b;
    }
    return { span, zero };
  }

  // The control a parameter gets (core/model/memmap.js controlKind): a list, a list of controller names, a
  // knob (typed values in the shown units), or a typed stored value.
  // row: the label of the layout row it is drawn in ("Knob 1": "Knob 1 Scene 1" reads "Scene 1" there)
  let initData = null; // the object's default values, made when a knob is first set back to its own
  function control(p0, group, row) {
    const p = view(p0);
    const value = readParam(data(), p);
    const label = shortLabel(shortLabel(p.label, group), row);
    const listed = controlKind(p);
    // a list of a true off / on pair is a lamp switch (controls.js offOnPair): the state is seen without reading, one
    // click changes it. Every other list stays a list, and so does what a definition asks for (control) or only shows.
    const pair = listed === 'select' && !p.control && !p.readOnly ? offOnPair(listOptions(p)) : null;
    const kind = pair ? 'switch' : listed;
    // the tooltip: what the setting does; the whole name first where the card shows a part of it or may cut it short
    const help = plainIcons(p.help);
    const whole = label !== p.label || label.length > 18;
    const tip = (alt) => (help ? (whole ? `${p.label}\n${help}` : help) : alt || p.label);
    const cw = columnWidth(row !== undefined);
    let cell = p0.dynamic ? null : cellOf.get(p0);
    if (cell && cell.cw !== cw) cell = null; // (the density was changed)
    const keep = (span, zero) => { cell = { span: fitSpan(span, label, cw), zero, cw }; if (!p0.dynamic) cellOf.set(p0, cell); };
    let el;
    if (kind === 'switch') {
      const two = pair || listOptions(p).slice(0, 2);
      el = switchField({ label, value, options: two, readOnly: p.readOnly, title: tip(), onChange: (v) => change(p0, v, el) });
      if (!cell) keep(cellSpan(Math.max(textWidth(two[0]?.[1]), textWidth(two[1]?.[1])) + 38, cw));
    } else if (kind === 'select' || kind === 'cc') {
      const list = kind === 'cc' ? ccOptions(p) : listOptions(p);
      const opts = list.map(([v, l]) => ({ value: v, label: l }));
      if (!opts.some((o) => o.value === value)) opts.push({ value, label: String(value) });
      el = selectField({ label, value, options: opts, readOnly: p.readOnly, lazy: true, onChange: (v) => change(p0, v, el) }); // (whole outside the control grid: cells())
      el.title = tip();
      if (!cell) keep(listSpan(list, cw));
    } else if (kind === 'number') {
      const { min, max } = paramRange(p);
      // a unit alone stands in the box ("ms"); a reading of the value (format) under it
      const unit = !p.format && typeof p.unit === 'string' ? p.unit.trim() : '';
      const reads = p.format ? (v) => formatParam(p, v) : null;
      el = numberField({ label, value, min, max, readOnly: p.readOnly, unit, format: reads, onChange: (v) => change(p0, v, el) });
      el.title = tip(`${p.label}: ${min}-${max}`);
      if (!cell) { // room for the box, and for what the value reads as under it
        let w = Math.max(String(min).length, String(max).length) * 8.6 + 34 + (unit ? textWidth(unit) + 6 : 0);
        if (reads) for (const v of [min, max, value]) { try { w = Math.max(w, textWidth(reads(v)) * 0.93 + 4); } catch { /* a format that needs more than a value */ } }
        keep(cellSpan(w, cw));
      }
    } else {
      const { min, max } = paramRange(p);
      if (!cell) { const k = knobCell(p, min, max, cw); keep(k.span, k.zero); }
      // a value that arrived (arrive()): the control starts at the value it showed and moves to the new one
      const from = arriving?.get(p0.key);
      const moves = typeof from === 'number' && from !== value && from >= min && from <= max;
      el = (kind === 'fader' ? fader : knob)({
        label, value: moves ? from : value, min, max, readOnly: p.readOnly, format: (v) => formatParam(p, v), onChange: (v) => change(p0, v, el), title: tip(),
        parse: (text, cur) => parseParam(p, text, cur), scale: scaleOf(p0, p), zero: cell.zero,
        reset: () => { try { return readParam((initData ??= obj.init()), p); } catch { return null; } }, // Delete: the value of "Default values"
      });
      if (moves) landing.push([p0.key, el]);
    }
    el.classList.add(`w${cell.span}`);
    if (p0.keepNext) el.dataset.keep = 'next'; // (cells(): one cell of the grid with the control after it)
    if (label !== p.label) el.dataset.name = p.label; // the whole name, for the line that names the control under the pointer (core/ui/readout.js)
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
        shownControls.get(key)?.setValue?.(readParam(data(), view(p)), false); // the card's control follows the graph, at once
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

  // A card's controls on the control grid (css .pgrid): the names on one line, the dials and lists on one centre line,
  // the values on one line. Controls with slide faders keep the wrapping row: they are the rows of a panel.
  // A list on the grid has the width of its cell and holds only its choice until it is used (selectField lazy); in a
  // wrapping row its width comes from its choices, so it is made whole there.
  const whole = (el) => { el.fill?.(); return el; };
  // Two controls that read as one (the first says keepNext) are one cell of the grid, as wide as both: the grid
  // cannot put them on two lines (css .pgrid > .pair)
  const widths = (el) => String(el.className || '').split(/\s+/).filter((c) => /^w\d+$/.test(c));
  const spanOf = (el) => Number(widths(el)[0]?.slice(1)) || 2;
  const fitPair = (pair) => {
    for (const c of widths(pair)) pair.classList.remove(c);
    pair.classList.add(`w${[...pair.childNodes].reduce((n, el) => n + spanOf(el), 0)}`);
    return pair;
  };
  const paired = (els) => {
    const out = [];
    for (let i = 0; i < els.length; i++) {
      if (els[i].dataset?.keep === 'next' && els[i + 1]) { out.push(fitPair(h('div.pair', els[i], els[i + 1]))); i++; } else out.push(els[i]);
    }
    return out;
  };
  const cells = (els, flex = false) => {
    const grid = !flex && !els.some((el) => el.classList.contains('fader'));
    return h('div.params' + (grid ? '.pgrid' : ''), grid ? paired(els) : els.map(whole));
  };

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
        header: (x, kind) => (x.header?.length ? h('div.params', x.header.map((p) => whole(control(p, undefined, kind === 'group' ? x.label : undefined)))) : null),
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
      content = h('div.col', others.length ? cells(others.map((p) => control(p, name))) : null,
        stepGrid(stepModel(ps, found, { steps: info?.steps || {}, value: (p) => readParam(data(), view(p)), view, group: name, all: obj.params, data })));
    }
    else if (rows) {
      // row labels longer than a number ("Sources", "Knob 1") get a column of their own width
      const words = rows.some((r) => String(r.label ?? '').length > 3);
      // rows of faders read as a panel: the row's name above it (the SHIFT row of a Nymphes), the faders in one line
      const faders = ps.some((p) => controlKind(view(p)) === 'fader');
      content = h('div.col.rows' + (faders ? '.fader-rows' : words ? '.word-labels' : ''), rows.map((r) => h('div.row.param-row', h('div.row-label', r.label),
        cells(r.keys.map((k) => byKey.get(k)).filter(Boolean).map((p) => control(p, name, typeof r.label === 'string' ? r.label : undefined)), faders))));
    } else content = cells(ps.map((p) => control(p, name)));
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
      st.naming = true; // (a typed name is no load: a failed read stays in the page head, and it is one undo step)
      try { g.setObjectData(obj.key, d, { edit: true, key: `name${i || ''}`, sent: !obj.notLive && !!nf.send && !!g.connected }); } finally { st.naming = false; }
      const out = obj.notLive ? null : nf.send?.(d, g.ctx, before);
      if (out) send(out, `${obj.key}:name${i || ''}`);
      renderHead(false);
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

  // What the person types is kept when the page or its head is drawn again (a read arrived, names came, another value
  // changed the page): the box with the focus gives its text and sets nothing more (typed()), and the same box of the
  // new page takes the text, the caret and the focus (retype()). Without it the browser tells a removed box that it lost
  // the focus, and half a value or half a name would be set and sent. A control is found again by its parameter, a
  // name box by its place among the name boxes. A control that only had the focus gets it back (the page does not
  // scroll).
  const nameBoxes = (roots) => roots.flatMap((r) => [...(r.querySelectorAll?.('.name-input') || [])]);
  const focusIn = (el) => (el?.matches?.('[tabindex]') ? el : el?.querySelector?.('[tabindex], select, input, button'));
  function holdTyping(roots) {
    const at = typeof document !== 'undefined' ? document.activeElement : null;
    if (!at || !roots.some((r) => r.contains?.(at))) return null;
    if (at.classList?.contains('name-input')) {
      const i = nameBoxes(roots).indexOf(at);
      const typed = at.typed?.() ?? null;
      return typed ? () => nameBoxes(roots)[i]?.retype?.(typed) : null;
    }
    for (const [key, el] of shownControls) {
      if (el !== at && !el.contains?.(at)) continue;
      const typed = el.typed?.() ?? null;
      return () => {
        const next = shownControls.get(key);
        if (!next || next === el) return;
        if (typed && next.retype) next.retype(typed);
        else if (!next.contains?.(document.activeElement)) focusIn(next)?.focus?.({ preventScroll: true });
      };
    }
    return null;
  }
  /** The page head drawn again. keep false: nothing typed is kept (the name box's own change draws it). */
  function renderHead(keep = true) {
    const put = keep ? holdTyping([stick, head]) : null;
    try { drawHead(); } finally { put?.(); }
  }
  function drawHead() {
    // a change made behind the page (an action of the definition, what a setting's `after` derives): a step, or a
    // part of the step of the control that was moved just now
    if (E) noteChange(E, data(), lastEdit && clockNow() - lastEdit.at < 100 ? lastEdit.key : null, true);
    sendBtn = null;
    const name = nf ? null : obj.name?.(data());
    // more than two name boxes (a combo and its parts) get a row of their own under the title and the buttons
    const ownRow = headNames.length > 2;
    const warned = typeof obj.warning === 'function' ? obj.warning(g.ctx) : obj.warning; // it may say that nothing goes live
    clear(stick).append(h('div.row.obj-head',
      h('h1', obj.label, name ? h('span.obj-name', `  ${name}`) : null, objBadge()),
      ...(ownRow ? [] : headNames.map((f) => nameBox(f, nfs.indexOf(f)))),
      h('div.obj-actions',
      targetSelect(),
      canFetch(obj) ? h('button.btn.primary', gate(obj.needs, { onclick: fetchObject, title: `Read the ${obj.label.toLowerCase()} from the ${g.entry.model}` }), icon('download'), 'Get from device') : null,
      obj.sendAll ? (sendBtn = h('button.btn', gate(obj.sendAll.needs ?? obj.needs, { onclick: sendWhole, title: obj.sendAll.title || '' }), obj.sendAll.label)) : null,
      ...(obj.actions || []).filter((a) => !a.available || a.available(g)).map((a) => {
        const why = a.disabled?.(g) || null;
        // an action that removes data is drawn as one: action.danger, or a label that starts with such a word
        const danger = a.danger ?? /^(Delete|Erase|Format|Initiali[sz]e)\b/.test(a.label);
        return h('button.btn' + (danger ? '.danger' : ''), gate(a.needs, { title: why || a.title || '', disabled: !!why, onclick: () => Promise.resolve(a.run(api)).catch((err) => g.error(err, a.label)) }), a.label);
      }),
      obj.toSyx ? h('button.btn', { onclick: exportSyx }, 'Export .syx') : null,
      obj.fromSyx ? h('button.btn', { onclick: importSyx }, 'Import .syx') : null,
      obj.init && obj.params?.length && !obj.readOnly && obj.mainlib !== false && g.host?.shell?.mainLibrary ? h('button.btn', { title: 'Load a Head Library patch into this page, send it to the edit buffer, or store it. A patch of another model goes through its translator.', onclick: () => importFromMainLibrary(g, obj).catch((err) => g.error(err, 'Import from Head Library')) }, 'Import from Head Library...') : null)),
      stateLine());
    paintState();
    clear(head).append(
    failedBanner(),
    ownRow ? h('div.row.obj-names', headNames.map((f) => nameBox(f, nfs.indexOf(f)))) : null,
    !loaded() && canFetch(obj) && (!E || g.loading.has(obj.key)) // (with a state line, that says "Not read: default values")
      ? h('div.notice', g.loading.has(obj.key) ? `Reading the ${obj.label.toLowerCase()} from the ${g.entry.model}...`
        : `Default values shown. Get from device reads the ${obj.label.toLowerCase()}${obj.notLive || warned ? '' : '; changes are sent as you make them'}.`)
      : null,
    warned ? h('div.notice.warn', h('b', 'Note: '), warned) : null,
    openChoicesNotice(g, obj), // a Head Library translation left choices for later (views/choices.js)
    obj.needs && g.cannot?.(obj.needs) ? h('div.notice.warn', `${g.cannot(obj.needs)} The editor keeps the changes made here. What the connection carries is still sent.`) : null,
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
    const pick = (key) => { if (key === st.section) return; st.section = key; keepView({ section: key }); st.entered = true; render(); };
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

  let packing = null; // the cards of the page kept packed (core/ui/pack.js)
  const packMemo = new Map(); // section -> the rows its cards had the last time (a page drawn again starts with them)
  function render() {
    const put = holdTyping([stick, head, body]); // (what the person types is kept: see renderHead)
    try { drawPage(); } finally { put?.(); }
  }
  function drawPage() {
    panel?.sync?.();
    packing?.disconnect();
    packing = null;
    const entered = !!st.entered; // another section was picked: its cards fade in
    st.entered = false;
    drawHead();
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
    // a card alone between wide cards (or alone on the page) takes two columns where the grid has them (css .multi > .lone)
    const isWide = (c) => !!c && c.classList.contains('wide');
    cards.forEach((c, i) => { if (!isWide(c) && (i === 0 || isWide(cards[i - 1])) && (i === cards.length - 1 || isWide(cards[i + 1]))) c.classList.add('lone'); });
    const grid = h('div.grid.cols-' + (obj.cols || 3) + (entered ? '.enter' : ''), cards);
    const memoKey = sections ? st.section : '';
    if (!packMemo.has(memoKey)) packMemo.set(memoKey, {});
    packing = packCards(grid, packMemo.get(memoKey)); // short cards leave no empty boxes (no layout to measure: the plain grid)
    body.append(grid);
    packing.pack(); // now, not at the next frame: what follows (the place the page was scrolled to) needs the heights
    if (obj.slots) renderSlots();
  }

  // sendAll.question (opt-in): a send that writes into the unit's memory asks first
  async function sendWhole() {
    panel?.settle?.();
    const q = obj.sendAll.question?.(data(), g.ctx);
    if (q && !(await confirmDialog(obj.sendAll.label, q, obj.sendAll.label, true))) return;
    send(obj.sendAll.build(data(), g.ctx));
    st.wholeSent = true; // a failure of this send offers "Try again" (the same call, with its question)
    if (E) noteSent(E, data());
    panel?.sent?.();
    renderHead(); // a warning can depend on what was sent (DEQ7: the memory it plays)
  }

  // ------------------------------------------------------------ undo, redo, compare and the state line (edits.js)
  // Under the head row: what the editor holds against the unit ("As read", "Changed", "Changed, not sent" ...), Undo,
  // Redo and Compare. A step is one move of one control; a read, a slot opened with Edit, a file and a library sound
  // are steps too, so nothing is lost when one of them replaces the sound.
  const UNDO_LIMIT = 24; // more changed settings than this go as the whole sound, where that send stores nothing
  const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '') ? 'Cmd' : 'Ctrl';
  let sendBtn = null; // the head's whole send: marked while the unit does not hold what the editor shows
  let stateEl = null; // the parts of the state line
  let lastEdit = null; // {key, at}: the control moved last (what its change brings with it joins its step)
  const clockNow = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  /** A change of the data made on this page: a step. sent false: the unit was not told. */
  function edited(key, sent) {
    if (!E) return;
    lastEdit = { key, at: clockNow() };
    noteChange(E, data(), key, sent, lastEdit.at);
    paintState();
  }
  /** May undo and compare send the whole of d? Only a sound, and only where that send stores nothing in the unit and
   *  asks nothing (sendto.js auditionRefusal: sendAll.memory, sendAll.question, def.sendQuestion). */
  const wholeOk = (d) => { try { return !!obj.sendAll?.build && !auditionRefusal(g, obj, d) && (!g.cannot || g.can(obj.sendAll.needs ?? obj.needs)); } catch { return false; } };
  /**
   * Tell the unit the change from `from` to `to` (a step of undo, redo or compare) the way a change on the page goes:
   * each setting that differs as its own message, through the same queue and pauses (generator.js changeMessages).
   * More than UNDO_LIMIT settings, or a change the single messages do not carry, go as the whole sound where wholeOk
   * allows it. Nothing is sent while changes wait for a send (notLive; some definitions say it by the unit's state:
   * live changes off) and without a connection: then the change is in the editor only. Where neither way carries
   * the whole change, the single messages there are go, and the state line says that something was not sent.
   * Returns 'params' | 'whole' | 'part' | false.
   */
  function tell(from, to) {
    if (obj.notLive || !g.connected || (g.cannot && !g.can(obj.needs))) return false;
    let list = null;
    try { list = changeMessages(obj, from, to, g.ctx); } catch { list = null; }
    if (list && (list.length <= UNDO_LIMIT || !wholeOk(to))) { for (const c of list) send(c.out, `${obj.key}:${c.key}`); return 'params'; }
    if (wholeOk(to)) { send(obj.sendAll.build(to, g.ctx)); return 'whole'; }
    let some = [];
    try { some = changeMessages(obj, from, to, g.ctx, { partial: true }) || []; } catch { some = []; }
    for (const c of some) send(c.out, `${obj.key}:${c.key}`);
    return some.length ? 'part' : false;
  }
  /** Other data in the editor (a step of undo, redo or compare), and the unit told. No 'object' event: not a load. */
  function swap(next) {
    const from = Uint8Array.from(data());
    const to = (g.objectData[obj.key] = Uint8Array.from(next));
    E.cur = Uint8Array.from(to);
    noteTold(E, from, to, tell(from, to));
  }
  /** swap(), and the page drawn as for values that arrive; the button that was pressed keeps the keyboard focus. */
  function put(next) {
    const at = typeof document !== 'undefined' ? document.activeElement : null;
    const which = stateEl ? ['undo', 'redo', 'compare'].find((k) => stateEl[k] === at) : null;
    swap(next);
    arrive();
    paintState();
    if (which && stateEl) [which, 'undo', 'redo', 'compare'].map((k) => stateEl[k]).find((b) => b && !b.disabled)?.focus?.({ preventScroll: true });
  }
  function undo() { if (!E || E.compare) return; const x = stepBack(E, data()); if (x) put(x); else paintState(); }
  function redo() { if (!E || E.compare) return; const x = stepOn(E, data()); if (x) put(x); else paintState(); }
  /** Compare: the sound as read is shown (and heard); again: the edited version is back. */
  function compare() {
    if (!E) return;
    look(E, data());
    if (E.compare) { const x = E.compare.edited; E.compare = null; put(x); return; }
    if (sameBytes(data(), E.base)) { paintState(); return; }
    E.compare = { edited: Uint8Array.from(data()) };
    put(E.base);
  }
  function stateLine() {
    stateEl = null;
    if (!E) return null;
    const s = {
      chip: h('span.state-chip', { role: 'status' }),
      undo: h('button.btn.small', { title: `Take the last change back (${MOD}+Z)`, onclick: undo }, icon('rotate-right', { cls: 'flip-x' }), 'Undo'),
      redo: h('button.btn.small', { title: `Make the change again (${MOD}+Y)`, onclick: redo }, icon('rotate-right'), 'Redo'),
      compare: h('button.btn.small.toggle', { onclick: compare }, icon('eye'), 'Compare'),
      note: h('span.small.muted.state-note'),
    };
    stateEl = s;
    return h('div.row.obj-state', s.chip, s.undo, s.redo, s.compare, s.note);
  }
  /** The state line (and the mark on the send button) as the data is now; the head is not drawn again. */
  function paintState() {
    const s = stateEl;
    if (!E || !s) return;
    const d = data();
    const what = obj.label.toLowerCase(), model = g.entry.model, origin = E.fromUnit ? 'read' : 'loaded';
    const c = stateChip(E, d, { loaded: loaded(), readable: canFetch(obj) });
    const whole = obj.sendAll ? ` "${obj.sendAll.label}" sends the whole ${what}.` : '';
    s.chip.className = `state-chip ${c.kind}`;
    s.chip.textContent = c.text;
    s.chip.title = {
      compare: `The ${what} as it was ${origin} is shown.`,
      stored: `The ${what} was stored in ${E.stored?.label}.`,
      default: `Default values are shown.${canFetch(obj) ? ` Get from device reads the ${what} from the ${model}.` : ''}${obj.notLive ? '' : ' Changes are sent as you make them.'}`,
      read: `The ${what} as it was read from the ${model}.`,
      loaded: `The ${what} as it was loaded into the editor.`,
      changed: `Changed since it was ${origin}.${obj.notLive ? '' : ' Changes are sent as you make them.'}`,
      unsent: `The ${model} does not have all of this.${whole}`,
    }[c.kind] || '';
    s.undo.disabled = !!E.compare || !E.H.canUndo;
    s.redo.disabled = !!E.compare || !E.H.canRedo;
    s.compare.disabled = !E.compare && !isChanged(E, d);
    s.compare.classList.toggle('on', !!E.compare);
    s.compare.setAttribute('aria-pressed', String(!!E.compare));
    s.compare.title = E.compare ? 'Bring your version back' : `Show the ${what} as it was ${origin}. Press again for your version.`;
    s.note.textContent = E.compare ? `The ${what} as ${origin} is shown. Compare again brings your version back.` : '';
    sendBtn?.classList.toggle('attn', c.kind === 'unsent');
  }
  // Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z (Cmd on a Mac) while this page is shown; a text box keeps its own undo, and a
  // dialog over the page takes the keys
  function stateKey(ev) {
    if (!alive || !E || ev.defaultPrevented || !(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
    const k = String(ev.key || '').toLowerCase();
    if (k !== 'z' && k !== 'y') return;
    const t = ev.target;
    if (t?.isContentEditable || /^textarea$/i.test(t?.tagName || '') || (/^input$/i.test(t?.tagName || '') && !/^(range|checkbox|radio|button)$/i.test(t.type || ''))) return;
    if (document.querySelector?.('wa-dialog[open], dialog[open]')) return;
    ev.preventDefault?.();
    if (k === 'z' && !ev.shiftKey) undo(); else redo();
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
    g.setObjectData(obj.key, d, { unsent: true });
    toast('Loaded into the editor. Use the send button to send it to the unit.', 'info');
  }

  // ------------------------------------------------------------ slots
  // One row of actions above the list: Play, Edit and Store act on the selected slot. A row shows the same three as
  // icons while it is selected or under the pointer. The card is built once and a names update redraws only what it
  // shows, so the list keeps its scroll position, the filter text and the keyboard focus.
  const sl = obj.slots ? { sel: g.viewState?.[obj.key]?.slotSel || null, filter: '', auto: !!g.viewState?.[obj.key]?.playOnSelect, shown: [], rows: new Map(), card: null } : null;
  const slotId = (i) => `slot-${obj.key}-${st.bank}-${i}`;
  const slotCount = () => (typeof obj.slots.count === 'function' ? obj.slots.count(st.bank, g.ctx) : obj.slots.count);
  const slotLabel = (i) => (obj.slots.slotLabel ? obj.slots.slotLabel(st.bank, i) : String(i + 1));
  const slotWord = (i) => String(slotLabel(i)).trim().replace(/\s+/g, ' '); // the label in a button text ("P  8" -> "P 8")
  /** The selected slot of the bank shown, or null. */
  const slotSel = () => (sl.sel && sl.sel.bank === st.bank ? sl.sel.i : null);
  /** The slot of the bank shown that the editor contents were read from or stored into (while they are still those), or null. */
  const slotInEditor = () => { const f = g.slotFrom?.[obj.key]; return f && f.bank === st.bank && f.data === g.objectData[obj.key] ? f.i : null; };
  const editorIsSlot = (bank, i) => { (g.slotFrom ??= {})[obj.key] = { bank, i, data: g.objectData[obj.key] }; };
  /** What the bank shown allows: {play, edit, store}, each the button's attributes (disabled + title when the connection cannot carry it) or null. */
  const slotActs = () => {
    const s = obj.slots;
    return {
      play: s.recall || s.play ? gate(s.recallNeeds, { title: 'Select this slot on the unit' }) : null,
      edit: s.fetch && s.readable?.(st.bank, g.ctx) !== false ? gate(slotNeeds(), { title: 'Read this slot into the editor' }) : null,
      store: s.store && s.writable?.(st.bank, g.ctx) !== false ? gate(s.storeNeeds ?? slotNeeds(), { title: 'Store the editor contents into this slot' }) : null,
    };
  };

  function slotCard() {
    if (sl.card) return sl.card;
    const c = sl.card = {};
    const act = (glyph, cls, run) => h(`button.btn.small${cls}`, { type: 'button', onclick: run }, icon(glyph), h('span'));
    c.title = h('h2');
    c.bank = h('select', { 'aria-label': 'Bank', onchange: () => { st.bank = Number(c.bank.value); keepView({ bank: st.bank }); c.wrap.scrollTop = 0; renderSlots(); autoNames(); } });
    c.note = h('div.slot-note');
    c.status = h('div.slot-status');
    c.filter = h('input.slot-filter', {
      type: 'search', placeholder: 'Filter: number or name', 'aria-label': 'Filter the list', title: 'Show only the slots whose number or name has these words',
      oninput: () => { sl.filter = c.filter.value; renderSlotRows(); },
      onkeydown: (ev) => {
        if (ev.key === 'ArrowDown' || ev.key === 'Enter') { // into the list, on the first slot shown
          ev.preventDefault();
          if (!sl.shown.includes(slotSel()) && sl.shown.length) selectSlot(sl.shown[0], { quiet: true });
          c.list.focus();
        } else if (ev.key === 'Escape' && sl.filter) { ev.stopPropagation(); c.filter.value = ''; sl.filter = ''; renderSlotRows(); }
      },
    });
    c.read = h('span.slot-read');
    c.play = act('play', '', () => { const i = slotSel(); if (i !== null) playSlot(i); });
    c.edit = act('pen', '.primary', () => { const i = slotSel(); if (i !== null) loadSlot(i); });
    c.store = act('floppy-disk', '', () => { const i = slotSel() ?? slotInEditor(); if (i !== null) storeSlot(i); });
    c.auto = h('button.btn.small.toggle.switch.slot-auto', {
      type: 'button', 'aria-pressed': 'false', title: 'On: the unit plays a slot as soon as you select it',
      onclick: () => { sl.auto = !sl.auto; keepView({ playOnSelect: sl.auto }, false); drawSlotActs(); },
    }, h('span.lamp'), h('span', 'Play on select'));
    c.body = h('tbody');
    c.list = h('table.list', { role: 'grid', tabindex: 0, 'aria-label': obj.slots.label || 'Memory', onkeydown: slotKey }, c.body);
    c.wrap = h('div.table-wrap.slot-table', c.list);
    c.say = h('div.small.muted.slot-say', { 'aria-live': 'polite' });
    c.keys = h('div.small.muted.slot-keys.key-hints');
    c.el = h('div.card.slots',
      h('div.card-head', c.title, c.read, c.bank), c.note, c.status,
      c.find = h('div.row.slot-find', c.filter, c.auto),
      h('div.row.slot-acts', c.play, c.edit, c.store),
      c.wrap, c.say, c.keys);
    clear(slotsEl).append(c.el);
    return c;
  }

  function renderSlots() {
    const s = obj.slots, c = slotCard();
    const banks = typeof s.banks === 'function' ? s.banks(g.ctx) : s.banks;
    c.title.textContent = s.label || 'Memory';
    const sig = banks.map(([v, l]) => `${v}\t${l}`).join('\n');
    if (c.bankSig !== sig) { c.bankSig = sig; clear(c.bank); for (const [v, l] of banks) c.bank.append(h('option', { value: v }, l)); }
    c.bank.value = String(st.bank);
    const names = bankNames(g, obj, st.bank);
    const count = slotCount();
    // the note: drawn again only when its text changes, so an opened "More" stays open
    const note = typeof s.note === 'function' ? s.note(st.bank, g.ctx) : s.note;
    if (c.noteText !== note) { c.noteText = note; clear(c.note); const n = note ? shortNote(note) : null; if (n) c.note.append(n); }
    // names still on their way (read in the background when the device connected)
    const pending = (s.autoNames || []).includes(st.bank) && (names.get(count - 1) == null || !!g.namesPending?.(obj.key, st.bank));
    const reading = pending && g.loadingStandard ? h('div.small.c-info', 'Reading names from the unit...') : null;
    // a names read in the background (generic/namesjob.js): its progress here, with Stop, when it is this bank's
    const job = g.namesJob || null;
    const mine = job && job.key === obj.key && job.bank === st.bank;
    const progress = mine ? h('div.row.small.c-info.names-job',
      h('span.grow', { title: job.bySlot ? 'Read one by one, so the pages\' own reads go in between' : 'Read as one dump of the bank' },
        job.stopped ? 'Stopping...' : `Reading names ${job.n}/${job.total}`),
      h('button.btn.small', { disabled: job.stopped, title: 'Stop reading names (the names read so far are kept)', onclick: () => job.stop() }, 'Stop')) : null;
    clear(c.status);
    for (const x of [reading, progress]) if (x) c.status.append(x);
    clear(c.read);
    if (canScan(obj, st.bank, g.ctx) && !mine) c.read.append(h('button.btn.small', gate(slotNeeds(), { onclick: scanNames, disabled: !!job, title: job ? `Wait: names of ${job.label} are being read` : 'Read every name in this bank' }), 'Read names'));
    c.filter.hidden = count <= 12 && !sl.filter; // a short list needs no filter
    c.find.hidden = c.filter.hidden && !(s.recall || s.play);
    renderSlotRows();
  }

  /** The rows of the bank shown (those the filter leaves), the selection and the action row. */
  function renderSlotRows() {
    const c = sl.card;
    const names = bankNames(g, obj, st.bank);
    const count = slotCount();
    if (sl.sel && (sl.sel.bank !== st.bank || sl.sel.i >= count)) sl.sel = null;
    const words = sl.filter.toLowerCase().split(/\s+/).filter(Boolean);
    const from = slotInEditor(), sel = slotSel();
    const top = c.wrap.scrollTop;
    sl.rows = new Map();
    sl.shown = [];
    clear(c.body);
    for (let i = 0; i < count; i++) {
      const label = slotLabel(i), name = names.get(i) ?? '';
      if (words.length) { const hay = `${label} ${name}`.toLowerCase(); if (!words.every((w) => hay.includes(w))) continue; }
      // a name remembered from an earlier session, not read from the device again yet
      const old = !names.fixed && g.nameUnconfirmed?.(obj.key, st.bank, i);
      const acts = h('td.slot-ic');
      const tr = h('tr', { id: slotId(i), role: 'row', 'aria-selected': 'false', onclick: () => selectSlot(i), ondblclick: () => openSlot(i), onmouseenter: () => slotIcons(i) },
        h('td.mono.muted', label),
        h('td.small' + (old ? '.muted' : ''), old ? { title: 'Remembered from last time. Not read from the unit again yet.' } : {}, name,
          from === i ? h('span.slot-mark', { title: 'The editor shows this slot' }, 'In the editor') : null),
        acts);
      sl.rows.set(i, { tr, acts, name });
      sl.shown.push(i);
      c.body.append(tr);
    }
    if (top) c.wrap.scrollTop = top;
    markSlot(sel, true, false);
    c.say.textContent = !words.length ? '' : sl.shown.length ? `${sl.shown.length} of ${count} shown` : 'No slot has these words.';
    c.say.hidden = !words.length;
    drawSlotActs();
  }

  /** The three actions of a row as icons (made when the row is selected or the pointer comes over it). */
  function slotIcons(i) {
    const r = sl.rows.get(i);
    if (!r || r.acts.firstChild) return;
    const a = slotActs(), l = slotWord(i), n = r.name ? `${l} ${String(r.name).trim()}` : l;
    const ic = (glyph, text, attrs, run) => (attrs ? h('button.icon-btn.small.square', {
      type: 'button', tabindex: -1, disabled: !!attrs.disabled, title: attrs.disabled ? attrs.title : text, 'aria-label': text,
      onclick: (ev) => { ev.stopPropagation(); clearTimeout(st.playTimer); selectSlot(i, { quiet: true }); sl.card.list.focus(); run(i); },
    }, icon(glyph)) : null);
    for (const b of [ic('play', `Play ${n}`, a.play, playSlot), ic('pen', `Edit ${n}`, a.edit, loadSlot), ic('floppy-disk', `Store in ${l}`, a.store, storeSlot)]) if (b) r.acts.append(b);
  }

  function markSlot(i, on, show = true) {
    const r = i === null ? null : sl.rows.get(i), list = sl.card.list;
    if (on) { if (r) list.setAttribute('aria-activedescendant', slotId(i)); else list.removeAttribute('aria-activedescendant'); }
    if (!r) return;
    r.tr.classList.toggle('sel', on);
    r.tr.setAttribute('aria-selected', on ? 'true' : 'false');
    if (!on) return;
    slotIcons(i);
    // into view inside the list (the page does not move)
    const w = sl.card.wrap;
    if (!show || typeof r.tr.getBoundingClientRect !== 'function' || typeof w.getBoundingClientRect !== 'function') return;
    const a = r.tr.getBoundingClientRect(), b = w.getBoundingClientRect();
    if (a.top < b.top) w.scrollTop -= b.top - a.top; else if (a.bottom > b.bottom) w.scrollTop += a.bottom - b.bottom;
  }

  /** Select slot i of the bank shown (null: none). quiet: "Play on select" does not play it. */
  function selectSlot(i, { quiet = false } = {}) {
    const was = slotSel();
    sl.sel = i === null ? null : { bank: st.bank, i };
    keepView({ slotSel: sl.sel }, false);
    if (was !== i) { markSlot(was, false); markSlot(i, true); }
    drawSlotActs();
    clearTimeout(st.playTimer);
    // only the slot the person stops on is played (arrow keys held down)
    const play = slotActs().play;
    if (i !== null && !quiet && sl.auto && play && !play.disabled) {
      const bank = st.bank;
      st.playTimer = setTimeout(() => { if (alive && st.bank === bank && slotSel() === i) playSlot(i); }, 180);
    }
  }

  /** Double click or Enter: the slot into the editor; a list without Edit plays it. */
  function openSlot(i) {
    clearTimeout(st.playTimer);
    selectSlot(i, { quiet: true });
    const a = slotActs();
    if (a.edit) { if (!a.edit.disabled) loadSlot(i); } else if (a.play && !a.play.disabled) playSlot(i);
  }

  function slotKey(ev) {
    const c = sl.card, list = sl.shown;
    if (ev.target !== c.list || !list.length || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    const at = list.indexOf(slotSel());
    const go = (k) => { ev.preventDefault(); selectSlot(list[Math.max(0, Math.min(list.length - 1, k))]); };
    if (ev.key === 'ArrowDown') go(at + 1);
    else if (ev.key === 'ArrowUp') go(at < 0 ? list.length - 1 : at - 1);
    else if (ev.key === 'Home') go(0);
    else if (ev.key === 'End') go(list.length - 1);
    else if (ev.key === 'PageDown') go(at + 10);
    else if (ev.key === 'PageUp') go(at < 0 ? 0 : at - 10);
    else if (ev.key === 'Enter' && at >= 0) { ev.preventDefault(); openSlot(list[at]); }
    else if (ev.key === ' ' && at >= 0) {
      ev.preventDefault();
      clearTimeout(st.playTimer);
      const play = slotActs().play;
      if (play && !play.disabled) playSlot(list[at]);
    }
  }

  /** The action row: the three buttons name the slot they act on; without a selection Store offers the slot in the editor. */
  function drawSlotActs() {
    const c = sl.card, a = slotActs(), i = slotSel();
    const put = (b, attrs, text, at, title) => {
      b.hidden = !attrs;
      if (!attrs) return;
      b.disabled = at === null || !!attrs.disabled;
      b.setAttribute('title', attrs.disabled ? attrs.title : at === null ? 'First select a slot in the list' : title || attrs.title);
      b.childNodes[1].textContent = text;
    };
    const word = i === null ? '' : ` ${slotWord(i)}`;
    put(c.play, a.play, `Play${word}`, i);
    put(c.edit, a.edit, `Edit${word}`, i);
    const to = i ?? slotInEditor();
    put(c.store, a.store, to === null ? 'Store' : `Store in ${slotWord(to)}...`, to, i === null && to !== null ? 'Store the editor contents into the slot they came from' : '');
    c.auto.hidden = !a.play;
    c.auto.classList.toggle('on', sl.auto);
    c.auto.setAttribute('aria-pressed', sl.auto ? 'true' : 'false');
    // the keys of the list, as far as the bank has the actions
    const sig = `${!!a.play}${!!a.edit}`;
    if (c.keySig !== sig) {
      c.keySig = sig;
      const key = (...x) => h('kbd', ...x);
      clear(c.keys).append(h('span', key(icon('arrow-up', { label: 'Up' })), key(icon('arrow-down', { label: 'Down' })), ' Move'));
      if (a.edit || a.play) c.keys.append(h('span', key('Enter'), a.edit ? ' Edit' : ' Play'));
      if (a.play) c.keys.append(h('span', key('Space'), ' Play'));
    }
  }

  // the row that was read into the editor or stored shows it for a moment (css .slots tr.flash)
  const flashSlot = (i) => sl.rows?.get(i)?.tr.classList.add('flash');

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
      const bank = st.bank;
      const d = await askedRead(g, () => obj.slots.fetch(api, bank, i));
      nameSlot(i, d);
      g.setObjectData(obj.key, d, { fromUnit: true });
      editorIsSlot(bank, i); // the row says so, and Store offers it
      if (alive && sl.card) { renderSlotRows(); flashSlot(i); }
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
    editorIsSlot(bank, i);
    if (E && sameBytes(sent, data())) { E.stored = { label, data: sent }; paintState(); } // (the state line says so until the next change)
    if (alive && sl.card) { renderSlotRows(); if (st.bank === bank) flashSlot(i); }
    toast(`Stored into ${label}`, 'good', 1500);
  }

  // slots.namesOnOpen (on by default where the names come from a dump or a name-only read: namesjob.js autoNamesOn):
  // the bank shown has its names read the first time it is shown in this session (when none were read or remembered
  // names wait to be confirmed); one bank at a time, in the background (a bank shown while another is read waits for it)
  function autoNames() {
    const s = obj.slots;
    // this page's read failed: nothing more is asked in the background until a read works (else "Try again" waits
    // behind a names request that gets no reply either). "Read names" of the list still reads them.
    if (st.failed?.kind === 'read') return;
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
  // the section and the bank shown last come back; one that is no longer there leaves the first
  const last = keptView();
  if (sections?.some((x) => x.key === last.section)) st.section = last.section;
  if (obj.slots && last.bank !== undefined) {
    const banks = typeof obj.slots.banks === 'function' ? obj.slots.banks(g.ctx) : obj.slots.banks;
    if (banks?.some(([v]) => v === last.bank)) st.bank = last.bank;
  }
  // the height of the head row, for what stays under it (css/app.css: --obj-head-h); a head of several rows on a low
  // window scrolls with the page
  let headWatch = null;
  if (typeof ResizeObserver === 'function' && root.style?.setProperty) {
    headWatch = new ResizeObserver(() => {
      const tall = stick.offsetHeight > Math.max(E ? 96 : 64, root.clientHeight * 0.2); // (one row of buttons, and the state line)
      stick.classList.toggle('loose', tall);
      root.style.setProperty('--obj-head-h', `${tall ? 0 : stick.offsetHeight}px`);
      // the room the slot list has: the height of the view, less the head row and what scrolls away under it
      root.style.setProperty('--obj-top-h', `${head.offsetHeight + (tall ? stick.offsetHeight : 0)}px`);
      root.style.setProperty('--view-h', `${root.clientHeight}px`);
    });
    headWatch.observe(stick);
    headWatch.observe(head);
    headWatch.observe(root);
  }
  // a page body of the definition's own (obj.panel)
  const panel = obj.panel?.({ g, obj, st, data, view, control, groupCard, graph, write, shown, render, send, api, fetch: fetchObject, sendWhole, params: paramByKey,
    slots: () => { renderSlots(); autoNames(); return slotsEl; } }) || null;
  render();
  // a definition's kept state is put back first (def.restore, module.js): it may hold what this page shows
  if (g.restoring) offs.push(g.on('restored', () => (g.loadingStandard ? offs.push(g.on('standard-loaded', openReads)) : openReads())));
  else if (g.loadingStandard) offs.push(g.on('standard-loaded', openReads));
  else {
    afterPaint(openReads);
    // opened before the ports were (a device that opens on its last page): the same reads once the unit is connected
    if (!g.connected && !g.demo) { const off = g.on('standard-loaded', () => { off?.(); openReads(); }); offs.push(off); }
  }
  // the scroll position of this session comes back with the section it belongs to
  if (last.scroll > 0 && last.at === st.section) {
    const put = () => { if (alive) root.scrollTop = last.scroll; };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(put); else put();
  }
  if (E && typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('keydown', stateKey);
    offs.push(() => document.removeEventListener('keydown', stateKey));
  }
  return { destroy() {
    // Compare is left with the page: the edited version is in the editor again, and the unit is told
    if (E?.compare) { const x = E.compare.edited; E.compare = null; try { swap(x); } catch { /* the device is closing */ } }
    panel?.settle?.(); alive = false; clearTimeout(st.jobTimer); clearTimeout(st.readsTimer); clearTimeout(st.playTimer); for (const off of offs) off?.();
    keepView({ scroll: root.scrollTop || 0, at: st.section }, false);
    headWatch?.disconnect(); packing?.disconnect(); for (const k of ['--obj-head-h', '--obj-top-h', '--view-h']) root.style?.removeProperty?.(k);
  } };
}
