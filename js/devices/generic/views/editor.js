// Object editor: shows a device object (patch, performance, system settings) with
// the values read from the device, sends each change live, and offers the object's
// own actions (send, store, recall) and a slot browser for its memory banks.
//
// Definition (def.objects[]):
//   key, page, label, size
//   notLive: true                        changes are not sent as they are made (an action sends them); undo, redo and
//                                        compare then change the editor only. As a getter it says so by the unit's state
//   history: false                       no undo steps and no state line (edits.js)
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
//                                        the lowest and the highest key of a range stand in one row, as lists of
//                                        notes (../keyranges.js), the lowest and the highest velocity as two
//                                        typed numbers; a split point, a root key or the note of a pad has a
//                                        button that takes a played key; keyRange: false leaves them as they are
//                                        (zones: false on the object: no picture of the zones over a keyboard;
//                                        zones: {low, high, vel, show, count, name, at}: the layers of a page that shows one at a time, ../keyranges.js)
//                                        keepNext: true (this control and the next one read as one, e.g. a
//                                        destination and its depth: they stay on one line of the card),
//                                        lineStart: true (this control starts a line of its card: the first
//                                        setting of each of several like sets, e.g. of a controller)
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
//                                        control: 'drawbar': a fader drawn as an organ's drawbar, for units with
//                                        real drawbars: 0 at the top, pulled down for more, the handle in the
//                                        colour of the footage in its label (or bar: 'brown' | 'white' |
//                                        'black'): ../drawbar.js. Every rule for faders holds for it.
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
//                                        Delay, Hold, Sustain, Sustain Time) or Rate 1-4 and Level 1-4 get one without it; false: none.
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
//   panel: (e) => {render(body, bar), shows(p), change?(p, v, ctl), settle?(), sync?(), received?(), sent?(),
//                  state?(), undo?(), redo?(), compare?()}
//                                        a page body of the definition's own instead of the section tabs and cards, made of
//                                        this editor's controls: e has {g, obj, st, data, view, control, groupCard, graph,
//                                        write, shown, render, send, api, slots, fetch, sendWhole, params}. render draws it
//                                        (bar: the place of the section tabs); shows(p): is p on the page now; change: a
//                                        control moved (default: write it, then shown); settle(): called before the object is
//                                        read, sent whole, stored, exported, another target chosen or the page left; sync():
//                                        at the start of every redraw; received(): the unit is about to change the data;
//                                        sent(): the whole object went out. A panel that keeps undo steps of its own
//                                        gives the head's state line its facts: state() -> {compare, fromUnit, changed,
//                                        unsent, canUndo, canRedo}, with undo(), redo() and compare(); it calls
//                                        e.stateChanged() when they change. First user: the ZEN-Core tone page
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
//     sends: true                        on a notLive object: this action sends the object as the editor shows it, and
//                                        run() gives true when it did (not when the person cancelled): the state line
//                                        then stops saying "not sent". sends: false: a label such as "Send..." that
//                                        sends something else. A send action without `sends`: the state line does not
//                                        say "not sent" at all (edits.js knowsSends)
//     available(g) -> bool               false: not shown (e.g. a function that needs a link bridge this app has not)
//     disabled(g) -> text | null         a text: shown disabled, the text as its tooltip (why not now)
//   target: {label, options(ctx) -> [[value, label]], value(), set(value)}
//                                        which copy on the device is edited (e.g. patch mode or a part)
//   liveLink(g) -> null | {step(from, to) -> 'params' | false}   (opt-in) a live link of the definition's own (a USB
//                                        network link) carries this object's changes now, not MIDI messages: a change
//                                        counts as sent, and a step of undo, redo or compare is given to step(). It
//                                        sends single settings only, never the whole sound and never a store; false:
//                                        nothing was sent (the settings alone do not carry the step). When the link
//                                        drops before a step has arrived, the definition says so (edits.js noteLost)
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

import { h, clear, toast, confirmDialog, dialog, formDialog, downloadBlob, pickFiles, safeFileName, shortNote, contextMenu, badge, menuButton, menuRule } from '../../../core/ui/dom.js';
import { icon } from '../../../core/ui/icons.js';
import { busyBlock } from '../../../core/ui/states.js';
import { rich, plainIcons } from '../../../core/ui/inline-icons.js';
import { knob, fader, selectField, numberField, textField, readField, switchField, offOnPair, cellSpan, listSpan, listWidth, textWidth } from '../../../core/ui/controls.js';
import { drawbar, drawbarName } from '../drawbar.js';
import { copyPart, copiedPart, partFits, pastePart, partAsIn, partTitle, copyValue, copiedValue, valueFits } from '../partcopy.js';
import { packCards } from '../../../core/ui/pack.js';
import { showControl, markFound, MARK_MS } from '../../../core/ui/found.js';
import { patternEditor } from '../../../core/ui/stepgrid.js';
import { findStepLanes, stepModel } from '../step-lanes.js';
import { keyRanges, readsNotes, valueForNote, valueForText, noteForValue, rangeButton, isVelocity, isOneKey, zonesOf, velocityOf, valueForVelocity, velocityForText, velocityMarks } from '../keyranges.js';
import { zonePicture } from '../../../core/ui/zones.js';
import { findEq } from '../eqfind.js';
import { findKeyTable, keyTable, mergeKeyCards, splitNames, LONG } from '../keytable.js';
import { findRowSets, LEAST_SCALES } from '../rowtable.js';
import * as tuned from '../tuning.js';
import { envelopeGraph, findEnvelopes, findStages } from '../../../core/ui/envgraph.js';
import { eqGraph } from '../../../core/ui/eqgraph.js';
import { readParam, writeShown, paramRange, formatParam, parseParam, paramScale, controlKind, listOptions, ccOptions, zeroValue } from '../../../core/model/memmap.js';
import { sysexMessages } from '../../../core/midi/smf.js';
import { isDamagedRoland } from '../../../core/midi/roland.js';
import { sendStore, tellRefusedSend } from '../answers.js';
import { sendOut, isEcho, objectApi, loadObject, canFetch, bankNames, canScan, namesSwitch, namesQuestion, NAMES_SWITCH, askedRead, asList } from '../objects.js';
import { editState, look, noteChange, noteTold, noteSent, noteLost, noteDiscard, stepBack, stepOn, isChanged, sameBytes, chip as stateChip, chipFor, waits, knowsSends } from '../edits.js';
import { teller } from '../tell.js';
import { checkStored, notStored } from '../storecheck.js';
import { beforeWrite } from '../beforewrite.js';
import { startNamesJob, autoNamesOn, readThisSession } from '../namesjob.js';
import { soundMenu } from './soundmenu.js';
import { openChoicesNotice } from './choices.js';
import { galleryGrid, galleryNote } from './gallery.js';
import { kitView } from './kit.js';
import { nameInput } from '../namefield.js';
import { multiParts } from './multi.js';
import { syxBytes } from '../fulldump.js';
import { rescanButton } from '../../../core/ui/ports.js';
import { setupItems } from '../unit-setup.js';
import { canFindDevice } from '../../identify.js';
import { withArticle } from '../../../core/article.js';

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
    const wait = busyBlock(panel ? null : body, `Reading ${obj.label}`); // (shows only when the read takes longer than 300 ms; a panel shows its own reads)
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
    } finally { wait.done(); g.loading.delete(obj.key); g.setBusy(0); }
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
      if (failed?.includes(obj.label)) fail({ kind: 'read', what: `Read ${obj.label}`, text: failed.refused?.[obj.label] ? `The ${g.entry.model} refused the request: ${failed.refused[obj.label]}.` : `No reply from the ${g.entry.model}.`, retry: fetchObject });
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
    const onMsg = (_msg, raw) => { if (take(raw)) arrive(); };
    const take = (raw, short = false) => {
      if (!raw || isEcho(g, raw)) return false;
      const next = obj.receive(raw, short ? Uint8Array.from(data()) : data(), g.ctx); // (a copy: some change what they get)
      if (!next || (short && sameBytes(next, data()))) return false;
      panel?.received?.();
      g.objectData[obj.key] = Uint8Array.from(next);
      if (E) noteChange(E, g.objectData[obj.key], 'unit', true);
      return true;
    };
    g.client.on('unsolicited', onMsg);
    offs.push(() => g.client.off?.('unsolicited', onMsg));
    // Controllers and program changes (a knob turned on the unit) come from the transport: 'unsolicited' carries System
    // Exclusive only. Each value is taken at once; the page is drawn at most every 80 ms, and not while a control of
    // it is held. A page that can be read takes none before its first read, and none during a dump.
    if (g.transport?.on) {
      let drawnAt = -1e9, timer = null;
      const draw = () => {
        timer = null;
        if (!alive) return;
        if (root.querySelector?.(':active')) { timer = setTimeout(draw, 80); return; }
        drawnAt = Date.now(); arrive();
      };
      offs.push(g.transport.on('midi', (raw) => {
        const kind = raw[0] & 0xf0;
        if ((kind !== 0xb0 && kind !== 0xc0) || g.client?.hold || (canFetch(obj) && !loaded())) return;
        if (take(raw, true)) timer ??= setTimeout(draw, Math.max(0, 80 - (Date.now() - drawnAt)));
      }), () => clearTimeout(timer));
    }
  }

  // Values that arrive (a read, a slot, a file, a change made on the unit): the page is drawn again, and each knob and
  // fader that was shown moves from the value it had to the new one in a short time (css .k-move), so the eye sees
  // what changed. Not in a burst: a knob turned on the unit sends many values a second, each is shown at once.
  let arriving = null; // key -> the value shown before, while the page is drawn again for arrived values
  let arrivedAt = -1e9;
  const landing = []; // [key, control]: built at the value it had, to move once the page is on the screen
  function arrive() {
    st.differCards = null; // ("Changed only": the cards are worked out again)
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
    edited(p.key, (!!out && !!g.connected) || !!obj.liveLink?.(g));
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
    } else { renderHead(); for (const name of drawn.keys()) paint(name); for (const el of patterns.values()) el.refresh?.(); if (zones?.el.parentNode) zones.refresh(); }
  }

  // ------------------------------------------------------------ controls
  const view = (p) => (p.dynamic ? { ...p, ...p.dynamic(data(), g.ctx) } : p);
  const paramByKey = new Map((obj.params || []).map((p) => [p.key, p]));
  const nextKey = new Map((obj.params || []).map((p, i, all) => [p.key, all[i + 1]?.key])); // (keepNext: the setting a control stays with)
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
        const next = control(p0, was.group, was.row, was.low);
        if (was.low) next.dataset.name = el.dataset.name;
        const on = el.parentNode?.classList;
        if (!was.low && !on?.contains('pgrid') && !on?.contains('pair')) next.fill?.(); // (a wrapping row: the list whole, cells())
        el.replaceWith(next);
        if (on?.contains('pair')) fitPair(next.parentNode); // (the pair is as wide as its two controls are now)
        if (typed && next.retype) next.retype(typed); else if (held) focusIn(next)?.focus?.({ preventScroll: true });
        remark(key);
        if (st.found?.key === key) keepFound();
      } else if (v !== was.v) { el.setValue?.(v); was.v = v; remark(key); }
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

  // The menus of a control, a card and a tab (U14): right-click, the menu key or Shift+F10. One listener for the whole
  // page: what was pressed is found from the event's target (controlOf: a control's element -> its parameter).
  const controlOf = new WeakMap();
  const origin = () => (E?.fromUnit ? 'read' : E?.kept ? 'kept' : 'loaded');
  /** A new value from a menu: as if the control was turned to it. */
  function setFromMenu(p0, v) {
    if (typeof v !== 'number') return;
    change(p0, v, shownControls.get(p0.key));
    shownControls.get(p0.key)?.setValue?.(readParam(data(), view(p0)));
  }
  const defaultOf = (p0) => { try { return readParam((initData ??= obj.init()), view(p0)); } catch { return null; } }; // (the value of "Default values")
  function controlMenu(ev, el, p0) {
    const p = view(p0), now = readParam(data(), p), shell = g.host?.shell, x = copiedValue();
    const text = (v) => { try { return String(formatParam(p, v)); } catch { return String(v); } };
    const copy = { label: 'Copy value', icon: icon('copy'), run: () => copyValue(p, now, text(now)) };
    if (p.readOnly) return [copy];
    const items = [], fits = valueFits(p, x), base = E && !E.compare && loaded() ? E.base : null;
    if (el.typeValue) items.push({ label: 'Type a value', icon: icon('pen'), after: true, run: () => shownControls.get(p0.key)?.typeValue?.() });
    let was = null;
    try { was = base ? readParam(base, p0.dynamic ? { ...p0, ...p0.dynamic(base, g.ctx) } : p0) : null; } catch { was = null; }
    if (typeof was === 'number') items.push({ label: `Set to the value as ${origin()}${was === now ? '' : ` (${text(was)})`}`, icon: icon('clock-rotate-left'), disabled: was === now, run: () => setFromMenu(p0, was) });
    const first = defaultOf(p0);
    if (typeof first === 'number') items.push({ label: `Set to the default value${first === now ? '' : ` (${text(first)})`}`, icon: icon('eraser'), disabled: first === now, run: () => setFromMenu(p0, first) });
    items.push(null, copy, { label: fits ? `Paste value (${text(x.v)})` : 'Paste value', icon: icon('paste'), disabled: !fits, title: fits ? '' : x ? `This setting cannot have the value of ${x.title}.` : 'Copy a value first.', run: () => setFromMenu(p0, x.v) });
    if (typeof shell?.mapControl === 'function' && (!shell.canMapControls || shell.canMapControls())) {
      items.push(null, { label: 'Map to a MIDI input...', icon: icon('keyboard'), title: `Move a control on your MIDI controller to change ${p0.label}`,
        run: () => Promise.resolve(shell.mapControl(g, obj, p0)).catch((err) => g.error(err, 'Map to a MIDI input')) });
    }
    return items;
  }
  /** The menu of a card ({section, group}) or of a tab ({section}): copy, paste, back to the sound as read. */
  function partMenu(where) {
    if (!E || E.compare || !paramsOf(where).length) return null;
    const d = data(), device = g.entry.id ?? g.entry.model, noun = where.group === undefined ? 'tab' : 'card', x = copiedPart(), asWas = loaded() || E.kept ? `values as ${origin()}` : 'default values';
    const fits = partFits(device, obj, where, d, g.ctx), next = fits ? pastePart(obj, where, d, g.ctx) : null, back = partAsIn(obj, where, E.base, d, g.ctx);
    const why = !x ? `Copy ${withArticle(noun)} first.` : x.kind !== noun ? `What you copied is ${withArticle(x.kind)}.` : x.device !== device || x.object !== obj.key ? 'What you copied is from another device or page.' : `${x.title} has other settings.`;
    return [
      { label: `Copy ${noun}`, icon: icon('copy'), title: `Copy the settings of ${partTitle(obj, where)}`, run: () => { const c = copyPart(device, obj, where, data(), g.ctx); toast(`${c.title} copied. Paste it from the menu of another ${noun} with the same settings.`, 'info'); } },
      { label: fits ? `Paste ${x.title}` : `Paste ${noun}`, icon: icon('paste'), disabled: !fits || sameBytes(next, d), title: !fits ? why : sameBytes(next, d) ? 'The settings are the same.' : '', run: () => putPart(where, next, d, `${x.title} pasted in ${partTitle(obj, where)}.`) },
      null,
      { label: `Set ${noun} to the ${asWas}`, icon: icon('clock-rotate-left'), disabled: sameBytes(back, d), title: sameBytes(back, d) ? 'Nothing in it was changed.' : '', run: () => putPart(where, back, d, `${partTitle(obj, where)} set to the ${asWas}.`) },
    ];
  }
  const paramsOf = (where) => obj.params.filter((p) => !p.hidden && !p.readOnly && (where.group === undefined ? p.section === where.section : p.group === where.group && (p.section === undefined || p.section === where.section)));
  /** Many settings at once, as one step of undo; the unit is told as with a step of undo (tell()). was: the data the menu was made for. */
  function putPart(where, next, was, said) {
    if (!alive || E.compare || !sameBytes(data(), was)) { toast('The sound changed while the menu was open. Open the menu again.', 'warn'); return; }
    if (where.group === undefined && where.section !== st.section && sections?.some((x) => x.key === where.section)) pickSection(where.section);
    const from = Uint8Array.from(data());
    look(E, from);
    g.objectData[obj.key] = Uint8Array.from(next);
    look(E, next);
    noteTold(E, from, next, tell(from, next));
    arrive();
    paintState();
    toast(said, 'good');
  }
  function pageMenu(ev) {
    if (ev.defaultPrevented) return; // (a page of the definition's own has its menu there)
    let items = null;
    for (let n = ev.target; n && n !== root && !items; n = n.parentNode) {
      const p0 = controlOf.get(n);
      if (p0) {
        if (n !== ev.target && n.typeValue && ev.target.tagName === 'INPUT') return; // the box a value is typed in: the browser's menu, for its text
        items = controlMenu(ev, n, p0);
      } else if (n.getAttribute?.('data-part')) items = partMenu({ section: sections ? st.section : undefined, group: n.getAttribute('data-part') }); // (a row that stands for a card)
      else if (n.classList?.contains('card-head')) items = partMenu({ section: sections ? st.section : undefined, group: n.parentNode.getAttribute('data-card') });
      else if (n.tagName === 'WA-TAB' && sections) items = partMenu({ section: n.getAttribute('panel') });
      else if (n.classList?.contains('section-bar') && sections) items = partMenu({ section: st.section });
    }
    if (!items) return;
    ev.preventDefault();
    contextMenu(ev, items);
  }
  for (const el of [barEl, body]) el.addEventListener('contextmenu', pageMenu);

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
  // A knob's cell: wider when its values are long texts. zero: the stored value its arc starts from (core/model/memmap.js
  // zeroValue).
  function knobCell(p, min, max, cw) {
    const fmt = (v) => { try { return String(formatParam(p, v)); } catch { return ''; } };
    const lo = fmt(min), hi = fmt(max);
    const span = Math.min(4, cellSpan(Math.max(textWidth(lo), textWidth(hi), textWidth(fmt(Math.round((min + max) / 2)))) * 0.93 + 14, cw));
    return { span, zero: zeroValue(p, min, max, fmt) };
  }

  // The control a parameter gets (core/model/memmap.js controlKind): a list, a list of controller names, a
  // knob (typed values in the shown units), or a typed stored value.
  // row: the label of the layout row it is drawn in ("Knob 1": "Knob 1 Scene 1" reads "Scene 1" there)
  let initData = null; // the object's default values, made when a knob is first set back to its own
  // low: in a table of rows, where a knob is a box for a number
  function control(p0, group, row, low = false) {
    const p = view(p0);
    const value = readParam(data(), p);
    const label = shortLabel(shortLabel(p.label, group), row);
    const range = rangeOf(p0);
    const lone = !range && oneKey(p0);
    const listed = range ? (range.kind === 'velocity' && !p.options ? 'number' : 'select') : lone ? 'select' : controlKind(p); // (the ends of a key range and one key: a list of notes)
    // a list of a true off / on pair is a lamp switch (controls.js offOnPair): the state is seen without reading, one
    // click changes it. Every other list stays a list, and so does what a definition asks for (control) or only shows.
    const pair = listed === 'select' && !p.control && !p.readOnly ? offOnPair(listOptions(p)) : null;
    const asShown = () => { const { min, max } = paramRange(p); return [min, max, value].some((v) => String(formatParam(p, v)) !== `${v}${!p.format && typeof p.unit === 'string' ? p.unit : ''}`); };
    const kind = pair ? 'switch' : low && listed === 'knob' ? (asShown() ? 'text' : 'number') : listed;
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
      // only shown, for good (p0.readOnly; a lock that a setting puts on keeps the list): its text
      el = p0.readOnly ? readField({ label, value, format: (v) => String(opts.find((o) => o.value === v)?.label ?? v) }) : selectField({ label, value, options: opts, readOnly: p.readOnly, lazy: true, onChange: (v) => change(p0, v, el) }); // (whole outside the control grid: cells())
      el.title = tip();
      if (low && !p0.readOnly) el.querySelector?.('select')?.style?.setProperty?.('width', `${Math.round(Math.max(56, Math.min(210, listWidth(list) + 46)))}px`); // (a column of lists: as wide as the choices, which are not put in yet)
      if (!cell) keep(listSpan(list, cw));
    } else if (kind === 'text') {
      const { min, max } = paramRange(p);
      el = p0.readOnly ? readField({ label, value, format: (v) => String(formatParam(p, v)) }) : textField({ label, value, min, max, readOnly: p.readOnly, format: (v) => formatParam(p, v), parse: (text, cur) => parseParam(p, text, cur), onChange: (v) => change(p0, v, el) });
      el.title = tip(`${p.label}: ${formatParam(p, min)} to ${formatParam(p, max)}`);
      if (!cell) keep(2);
    } else if (kind === 'number') {
      const { min, max } = paramRange(p);
      // a unit alone stands in the box ("ms"); a reading of the value (format) under it
      const unit = !p.format && typeof p.unit === 'string' ? p.unit.trim() : '';
      const reads = p.format && !range && !(low && [min, max, value].every((v) => Number(formatParam(p, v)) === v)) ? (v) => formatParam(p, v) : null; // (a velocity: the number alone, not 001 too)
      el = p0.readOnly ? readField({ label, value, format: (v) => (reads ? String(reads(v)) : `${v}${unit ? ` ${unit}` : ''}`) }) : numberField({ label, value, min, max, readOnly: p.readOnly, unit, format: reads, onChange: (v) => change(p0, v, el) });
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
      const bar = kind === 'fader' && p.control === 'drawbar'; // (memmap.js controlKind: a fader in all but its drawing)
      el = (bar ? drawbar : kind === 'fader' ? fader : knob)({
        label, value: moves ? from : value, min, max, readOnly: p.readOnly, format: (v) => formatParam(p, v), onChange: (v) => change(p0, v, el), title: tip(),
        parse: (text, cur) => parseParam(p, text, cur), scale: scaleOf(p0, p), zero: cell.zero,
        reset: () => { try { return readParam((initData ??= obj.init()), p); } catch { return null; } }, // Delete: the value of "Default values"
        ...(bar ? { name: drawbarName(p.label, row, group), colour: p.bar } : null),
      });
      if (moves) landing.push([p0.key, el]);
    }
    el.classList.add(`w${cell.span}`);
    if (range) el.dataset.range = range.low === p0 ? 'low' : 'high'; // (paired(): one row with the other end)
    else if (lone && !p0.keepNext && !p0.readOnly) el.dataset.range = 'one';
    else if (p0.keepNext && nextKey.get(p0.key)) el.dataset.keep = nextKey.get(p0.key); // (cells(): one cell of the grid with the control of the setting after it)
    if (p0.lineStart) el.dataset.line = '1'; // (cells(): the line before it ends)
    if (label !== p.label) el.dataset.name = p.label; // the whole name, for the line that names the control under the pointer (core/ui/readout.js)
    shownControls.set(p0.key, el);
    shownAs.set(p0.key, { sig: sigOf(p, value), v: value, group, row, low });
    controlOf.set(el, p0);
    return el;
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
        controlOf.set(inp, p0);
        return h('tr', h('td.mono', p.label), h('td.small', rich(p.help || '')), h('td', inp), shown, h('td.small.muted.mono', `${min}-${max}`));
      }))));
  }

  /** One value for each key as a table (keytable.js). */
  function keysTable(model, title) {
    const table = keyOnly(model), tools = keyTools(model, String(title));
    if (!tools) return table;
    table.prepend(tools.note); // (over the table: it is seen where the button was pressed)
    table.prepend(tools.bar);
    table.addEventListener('paste', tools.paste);
    return table;
  }
  /** Copy, paste and Scala files for a whole table (tuning.js), and what the last of them had to round or cut. */
  const keyNotes = new Map(); // the table's name -> {text, data: the bytes it was said about}
  function keyTools(model, title) {
    const cells = model.rows.flatMap((row) => row.cells).filter(Boolean), owned = new Map(cells.map((p) => [p, paramByKey.get(p.key)]));
    if (!cells.length || cells.every((p) => p.readOnly)) return null;
    const text = (p, v) => String(formatParam(p, v)), now = (p) => readParam(data(), p), tuning = tuned.tuningOf(model, text, title);
    const note = h('div.small.key-note', { role: 'status' }), noteKey = `${sections ? st.section : ''}\n${title}`, kept = keyNotes.get(noteKey);
    if (kept && sameBytes(kept.data, data())) note.textContent = kept.text;
    /** The values as one step of undo; list: [[p, value]]. */
    const put = (list, said) => {
      if (!list.length) { toast('No value was found for this table.', 'warn'); return; }
      const was = Uint8Array.from(data()), next = Uint8Array.from(was);
      for (const [p, v] of list) if (!p.readOnly) writeShown(next, owned.get(p), v, g.ctx);
      if (sameBytes(next, was)) { toast('The table has these values already.', 'info'); return; }
      if (E.compare) { toast('Stop Compare first.', 'warn'); return; }
      keyNotes.set(noteKey, { text: said, data: next });
      putPart({ group: title }, next, was, `${title}: ${/^\d+ values? set/.exec(said)[0]}.`);
      for (const el of body.querySelectorAll?.('.key-note') || []) if (el.dataset.of === noteKey && sameBytes(data(), next)) el.textContent = said;
    };
    note.dataset.of = noteKey;
    const place = (table, at) => {
      const { cells: found, left } = tuned.placeTable(model, table, at), good = [];
      let unread = 0;
      for (const [p, t] of found) {
        const v = tuning ? tuned.centsIn(model, p, t) : parseParam(p, t, now(p));
        if (v === null) unread++; else good.push(tuning ? [p, v, tuned.nameOfCell(model, p)] : [p, v]);
      }
      const result = tuning ? tuned.fit(tuning, good) : { values: good };
      put(result.values, tuned.saying(result, tuning, { left, unread }));
    };
    const copy = async () => {
      const t = tuned.tableText(model, (p) => (tuning ? tuned.cellCents(tuning, p, now(p)) : text(p, now(p))));
      try { await navigator.clipboard.writeText(t); toast('Table copied. Paste it here, in another tuning table or in a spreadsheet.', 'good'); } catch { await askText('Copy table', 'Copy this text.', t, false); }
    };
    const askText = (head, words, value, take = true) => { const box = h('textarea.mono', { rows: 10, 'aria-label': words }, value); return dialog(head, h('div.col.wide', h('p', words), box), take ? [{ label: 'Cancel', value: null }, { label: 'Paste', primary: true, value: () => box.value }] : [{ label: 'Close', value: null, primary: true }]); };
    const paste = async () => {
      let t = null;
      try { t = await navigator.clipboard.readText(); } catch { /* the browser does not give it: the person pastes it in a box */ }
      if (!t?.trim()) t = await askText('Paste table', 'Paste the copied table here.', '');
      if (t && alive) place(tuned.readTable(t));
    };
    const parts = model.rows[0].octave === undefined && model.rows.length > 1, roots = tuned.rootsOf(model);
    const root = { key: 'root', label: 'First note of the scale', type: 'select', value: tuned.middleOf(model), options: roots }, part = (all) => ({ key: 'row', label: 'Part', type: 'select', value: all ? 'all' : 0, options: [...(all ? [{ value: 'all', label: 'All' }] : []), ...model.rows.map((r, i) => ({ value: i, label: r.name || r.label }))] });
    const load = async () => {
      const [file] = await pickFiles('.scl,text/plain');
      if (!file) return;
      try {
        const scale = tuned.parseScl(new TextDecoder().decode(await file.arrayBuffer())), n = scale.cents.length, end = Number(scale.cents[n - 1].toFixed(2));
        tuned.sclCells(model, scale, { root: root.value }); // (a scale that does not fit this table says so before the questions)
        const to = await formDialog('Load a Scala scale', [root, { key: 'keep', label: 'Stays at its normal pitch', type: 'select', value: 'root', options: [{ value: 'root', label: 'The first note of the scale' }, { value: 'a', label: 'A' }] }, ...(parts ? [part(true)] : [])], 'Load', `${scale.name || file.name}: ${n} ${n === 1 ? 'note' : 'notes'}, repeats after ${end} cents. ${tuning.says}`);
        if (!to || !alive) return;
        const result = tuned.fit(tuning, tuned.sclCells(model, scale, { root: Number(to.root), keep: to.keep, row: !parts || to.row === 'all' ? null : Number(to.row) }).map(([p, c]) => [p, c, tuned.nameOfCell(model, p)]));
        put(result.values, tuned.saying(result, tuning));
      } catch (err) { toast(`${file.name}: ${err.message}`, 'bad'); }
    };
    const save = async () => {
      const name = obj.name?.(data()) || title, to = await formDialog('Save a Scala scale', [{ key: 'name', label: 'Name', value: String(name).trim() || title }, root, ...(parts ? [part(false)] : [])], 'Save');
      if (!to || !alive) return;
      try {
        const out = tuned.sclFrom(model, (p) => tuning.cents(p, now(p)), { root: Number(to.root), row: parts ? Number(to.row) : 0, near: tuning.step * 1.01 });
        downloadBlob(tuned.makeScl(to.name, out.cents, out.from ? [`One note for each key, from ${out.from}`] : []), `${safeFileName(to.name)}.scl`, 'text/plain');
        toast(out.from ? `Saved with a note for each key. To load it again, choose ${out.from} as the first note.` : 'Scale saved.', 'good');
      } catch (err) { toast(err.message, 'bad'); }
    };
    const btn = (label, name, title_, run) => h('button.btn.small', { type: 'button', title: title_, onclick: run }, icon(name), label);
    const bar = h('div.row.key-tools', { role: 'group', 'aria-label': `${title}: whole table` },
      btn('Copy table', 'copy', tuning ? 'Copy all values in cents' : 'Copy all values', copy), btn('Paste table', 'paste', 'Paste a table from here, another device or a spreadsheet. One row alone fills every row.', paste),
      tuning ? [btn('Load .scl', 'file-import', 'Load a scale from a Scala file', load), btn('Save .scl', 'file-export', 'Save this scale as a Scala file', save)] : null);
    return { bar, note, paste: (ev) => { // Ctrl+V of more than one value in a cell: a block from that cell
      const t = ev.clipboardData?.getData?.('text/plain') ?? '';
      if (!/\t|\n./.test(t.trim())) return;
      let at = null;
      model.rows.forEach((row, r) => row.cells.forEach((p, c) => { if (p && shownControls.get(p.key) === ev.target) at = { r, c }; }));
      if (!at) return;
      ev.preventDefault();
      const table = tuned.readTable(t);
      place(table, table.heads ? null : at);
    } };
  }
  const keyOnly = (model) => keyTable(model, {
    read: (p) => readParam(data(), p), text: (p, v) => String(formatParam(p, v)), parse: (p, t) => parseParam(p, t, readParam(data(), p)),
    change: (p, v, inp) => change(paramByKey.get(p.key), v, inp),
    made: (p, inp, v) => { const p0 = paramByKey.get(p.key); shownControls.set(p.key, inp); shownAs.set(p.key, { sig: sigOf(p, v), v, table: true }); controlOf.set(inp, p0); },
    hint: 'Click a value and type. Enter, Up and Down go to the next row.',
  });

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
    el?.onLight?.(lightControls); // (a graph: its handles light their controls)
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
  // Decay or Release, with Delay, Hold, Sustain, Sustain Time;
  // or numbered stages: Rate 1-4 and Level 1-4)
  const autoEnvelopes = (group, ps) => {
    const list = ps.map((p0) => { const p = view(p0); return { key: p.key, label: shortLabel(p.label, group), knob: !p.readOnly && ['knob', 'fader'].includes(controlKind(p)) }; });
    const found = findEnvelopes(group, list); return found.length || obj.groupInfo?.[group]?.draw ? found : findStages(group, list);
  };

  let litControls = [], litBy = null;
  /** The controls of these settings lit (null: none): the pointer or the focus is on their handle in a graph. */
  function lightControls(keys) {
    for (const el of litControls) el.classList.remove('lit');
    litControls = (keys || []).map((k) => shownControls.get(k)).filter(Boolean);
    for (const el of litControls) el.classList.add('lit');
  }
  /** The pointer or the focus is on a control: the handle of a graph that sets the same setting lights. */
  function lightHandle(target) {
    const at = target?.closest?.('.knob, .fader, .pfield') ?? null;
    if (at === litBy) return;
    litBy = at;
    const graphs = [...drawn.values()].filter((d) => d.el?.light);
    if (!graphs.length) return;
    let key = null;
    if (at) for (const [k, el] of shownControls) if (el === at || el.contains?.(at)) { key = k; break; }
    for (const d of graphs) d.el.light(key);
  }
  body.addEventListener?.('pointerover', (ev) => lightHandle(ev.target));
  body.addEventListener?.('pointerleave', () => lightHandle(null));
  body.addEventListener?.('focusin', (ev) => lightHandle(ev.target));

  // groupInfo.envelope / groupInfo.eq (or the envelopes found in the card): one draw function for them all
  function graphsFor(name, ps, info) {
    // groupInfo.envelope may be a function of the card's parameters: (ps, data, ctx) -> spec | [spec] | false
    // (one group name used by several sections, e.g. the JV-2080's Pitch / Filter / Amplifier for each tone)
    let envSpec = info?.envelope;
    if (typeof envSpec === 'function') { try { envSpec = envSpec(ps, data(), g.ctx); } catch { envSpec = false; } }
    const envs = envSpec === false ? [] : envSpec ? [].concat(envSpec) : info?.pattern || info?.table ? [] : autoEnvelopes(name, ps);
    const eqs = info?.eq ? [].concat(typeof info.eq === 'function' ? info.eq(ps, data(), g.ctx) || [] : info.eq) : []; // (a function: one card name on several tabs)
    const byName = () => { try { return findEq(name, ps.map(view), (k) => valueOf(k)?.v); } catch { return []; } };
    const found = !eqs.length && info?.eq === undefined && !info?.pattern && !info?.table && g.host?.shell?.ux?.eqByName !== false && byName().length > 0;
    if (!envs.length && !eqs.length && !found) return null;
    return ({ prev, set }) => {
      if (found) eqs.splice(0, eqs.length, ...byName()); // (a band's type may have changed)
      const box = prev?.graphs ? prev : Object.assign(h('div.card-graphs'), { graphs: [] });
      const setOk = (key, v) => { const x = valueOf(key); if (x && !x.readOnly) set(key, v); };
      const els = [
        ...eqs.map((spec, i) => eqGraph({ spec, get: valueOf, set: setOk, prev: box.graphs[i] })),
        ...envs.map((spec, i) => envelopeGraph({ spec, get: valueOf, set: setOk, prev: box.graphs[eqs.length + i] })),
      ];
      if (!prev?.graphs) box.append(...els);
      box.graphs = els;
      // a handle and the controls of its settings light each other
      box.onLight = (fn) => { for (const el of els) el.onLight(fn); };
      box.light = (key) => { for (const el of els) el.light(key); };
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
  // Two controls that read as one (the first says keepNext; the second is the setting after it in the definition)
  // are one cell of the grid, as wide as both: the grid cannot put them on two lines (css .pgrid > .pair). When the
  // second is not shown, the first stands alone
  const widths = (el) => String(el.className || '').split(/\s+/).filter((c) => /^w\d+$/.test(c));
  const spanOf = (el) => Number(widths(el)[0]?.slice(1)) || 2;
  const fitPair = (pair) => {
    for (const c of widths(pair)) pair.classList.remove(c);
    pair.classList.add(`w${[...pair.childNodes].reduce((n, el) => n + spanOf(el), 0)}`);
    return pair;
  };
  const paired = (all) => {
    const out = [], els = withRanges(all);
    for (let i = 0; i < els.length; i++) {
      if (els[i].dataset?.line && out.length) out.push(h('div.pbreak')); // lineStart: this control starts a line
      if (els[i].dataset?.keep && els[i + 1] && shownControls.get(els[i].dataset.keep) === els[i + 1]) { out.push(fitPair(h('div.pair', els[i], els[i + 1]))); i++; } else out.push(els[i]);
    }
    return out;
  };
  // The ends of a key range (../keyranges.js), when both are on the page now and read as notes.
  const noteEnds = new WeakMap(); // a setting that does not change its looks -> its values read as notes
  const isNotes = (p0) => { if (p0.dynamic) return readsNotes(asView(p0)); if (!noteEnds.has(p0)) noteEnds.set(p0, readsNotes(p0)); return noteEnds.get(p0); };
  function rangeOf(p0) {
    const r = keyRanges(obj.params).get(p0.key);
    if (!r || (r.low !== p0 && r.high !== p0)) return null;
    if (isNotes(r.low) && isNotes(r.high)) return r;
    return isVelocity(asView(r.low), asView(r.high)) ? { ...r, kind: 'velocity' } : null;
  }
  const oneKey = (p0) => isOneKey(asView(p0)) && isNotes(p0);
  const rangeButtons = new Map(); // the lowest key's setting -> its button
  let forKey = null; // a range that waits for a key while the page is drawn again: it goes on on the new button
  const stopRanges = () => { forKey = null; for (const [k, b] of rangeButtons) { const at = b.stop(); if (at) forKey = { key: k, ...at }; } rangeButtons.clear(); };
  const reads = (p) => formatParam(view(p), readParam(data(), view(p)));
  const keptButton = (key, button) => {
    rangeButtons.set(key, button);
    if (forKey?.key === key) { button.resume(forKey.first); forKey = null; }
    return button;
  };
  function oneKeyCell(el) {
    const p0 = controlOf.get(el), name = p0.group && !String(p0.label).startsWith(p0.group) ? `${p0.group} ${p0.label}` : p0.label;
    const button = keptButton(p0.key, rangeButton({ g, one: true, name, fields: () => [shownControls.get(p0.key)], said: () => reads(p0), set: (_end, note) => setFromMenu(p0, valueForNote(view(p0), note)) }));
    const cell = fitPair(h('div.pair.range', el, button));
    if (el.dataset.line) cell.dataset.line = '1';
    return cell;
  }
  /** The controls of a card with each range as one cell: the lowest key, the highest key, the button for two played keys
   *  (velocities: the two numbers); a setting that is one key with the button for it. */
  function withRanges(els) {
    if (!els.some((el) => ['low', 'one'].includes(el.dataset?.range))) return els;
    const out = [...els];
    for (const low of els) {
      if (low.dataset?.range === 'one') { out[out.indexOf(low)] = oneKeyCell(low); continue; }
      if (low.dataset?.range !== 'low') continue;
      const p0 = controlOf.get(low), { high, kind } = rangeOf(p0) || {}, other = high && shownControls.get(high.key), i = out.indexOf(low), j = out.indexOf(other);
      if (j < 0) continue;
      const button = kind === 'velocity' || p0.readOnly || high.readOnly ? null : keptButton(p0.key, rangeButton({
        g, name: p0.group || obj.label, fields: () => [shownControls.get(p0.key), shownControls.get(high.key)], said: () => `${reads(p0)} to ${reads(high)}`,
        set: (end, note) => { const p = end === 'low' ? p0 : high; setFromMenu(p, valueForNote(view(p), note)); },
      }));
      const cell = fitPair(h('div.pair.range', low, other, button));
      if (low.dataset.line || other.dataset.line) cell.dataset.line = '1';
      out[Math.min(i, j)] = cell;
      out.splice(Math.max(i, j), 1);
    }
    return out;
  }
  const cells = (els, flex = false) => {
    const grid = !flex && !els.some((el) => el.classList.contains('fader'));
    return h('div.params' + (grid ? '.pgrid' : ''), grid ? paired(els) : els.map(whole));
  };

  // The zones of a combi, a setup, a performance or a multi over a keyboard (core/ui/zones.js), above the first card with
  // the key range of a zone. More than ZONES_ALL zones: those over the whole keyboard are left out until asked for.
  const ZONES = 'Key zones', ZONES_ALL = 8;
  let zones = null; // the picture: the same element while the page is open, also when the page is drawn again
  // (obj.zones.count: the layers of a page that shows one at a time; its settings are read with layer n shown)
  const upTo64 = (list) => (list.length > 64 ? [] : list);
  const inLayer = (z, fn) => (z.n === undefined ? fn() : obj.zones.at(z.n, fn));
  const layerZones = () => {
    const Z = obj.zones, [low, high] = [Z.low, Z.high].map((k) => paramByKey.get(k)), vel = Z.vel && { low: paramByKey.get(Z.vel[0]), high: paramByKey.get(Z.vel[1]) };
    const many = Z.count(data());
    return (Array.isArray(many) ? many : Array.from({ length: many }, (_, n) => n)).map((n) => ({ id: `${low.key}#${n}`, n, name: Z.name(n), low, high, vel, section: low.section, group: low.group }));
  };
  const zoneList = () => upTo64((obj.zones?.count ? layerZones() : zonesOf(obj)).filter((z) => inLayer(z, () => !asView(z.low).hidden && !asView(z.high).hidden && isNotes(z.low) && isNotes(z.high))));
  const hasVel = (z) => !!z.vel && inLayer(z, () => { const a = asView(z.vel.low), b = asView(z.vel.high); return !a.hidden && !b.hidden && isVelocity(a, b); });
  const byVelocity = () => st.zonesBy === 'velocity';
  function zonesNow() {
    const d = data(), V = byVelocity(), all = V ? zoneList().filter(hasVel) : zoneList(), place = V ? velocityOf : noteForValue;
    const shownLayer = obj.zones?.count ? readParam(d, view(paramByKey.get(obj.zones.show))) : 0;
    let list = all.map((z) => inLayer(z, () => {
      const [p, q] = V ? [z.vel.low, z.vel.high] : [z.low, z.high], low = view(p), high = view(q), a = paramRange(low), b = paramRange(high), lv = readParam(d, low), hv = readParam(d, high);
      const ends = [place(low, a.min), place(low, a.max), place(high, b.min), place(high, b.max)];
      return {
        id: z.id, name: z.name, low: place(low, lv), high: place(high, hv), lowText: String(formatParam(low, lv)), highText: String(formatParam(high, hv)),
        least: Math.min(...ends), most: Math.max(...ends),
        fixed: !!low.readOnly || !!high.readOnly, current: z.n !== undefined ? z.n === shownLayer : !!sections && z.section !== undefined && z.section === st.section, section: z.section,
      };
    }));
    if (list.every((z) => z.current)) for (const z of list) z.current = false;
    let more = 0;
    if (list.length > ZONES_ALL && !st.zonesAll) {
      const seen = (st.zonesSeen ??= new Set()); // (a zone that was shown stays when it is made as wide as the keyboard)
      for (const z of list) if (z.current || z.low > z.least || z.high < z.most) seen.add(z.id);
      const shownNow = list.filter((z) => seen.has(z.id));
      more = list.length - shownNow.length;
      list = shownNow;
    }
    if (V) return { zones: list, more, marks: all.length ? inLayer(all[0], () => velocityMarks(view(all[0].vel.low))) : [] };
    const p = all.length ? view(all[0].low) : null;
    return { zones: list, more, nameOf: p ? (n) => { const v = n + noteForValue(p, 0) * -1, { min, max } = paramRange(p); return v >= min && v <= max ? String(formatParam(p, v)).replace(/\s/g, '').replace(/^\d+\((.+)\)$/, '$1') : ''; } : null };
  }
  function zoneCard() {
    if (!zones) {
      // the setting of an end (a layer that is not shown is shown first: its settings are the ones that change)
      const settingOf = (id, end) => {
        const z = zoneList().find((x) => x.id === id);
        if (z?.n !== undefined) { const show = paramByKey.get(obj.zones.show); if (readParam(data(), view(show)) !== z.n) setFromMenu(show, z.n); }
        return byVelocity() ? z?.vel?.[end] : z?.[end];
      };
      zones = zonePicture({
        get: zonesNow, all: () => { st.zonesAll = true; zones.refresh(); }, go: (id) => { const p0 = settingOf(id, 'low'); if (p0) focusParam(p0.key); },
        set: (id, end, n) => { const p0 = settingOf(id, end); if (p0) setFromMenu(p0, (byVelocity() ? valueForVelocity : valueForNote)(view(p0), n)); },
        typed: (id, end, text) => { const p0 = settingOf(id, end), v = p0 ? (byVelocity() ? velocityForText : valueForText)(view(p0), text) : null; if (v === null) return false; setFromMenu(p0, v); return true; },
      });
    }
    const canVel = zoneList().filter(hasVel).length > 1;
    if (!canVel) st.zonesBy = 'keys';
    zones.refresh();
    const card = foldable(h('div.card.wide.zone-card', { 'data-card': ZONES }), ZONES);
    const hint = h('span.small.muted'), by = canVel ? [['keys', 'Keys'], ['velocity', 'Velocity']].map(([id, text]) => h('button.btn.small', { type: 'button', dataset: { by: id }, onclick: () => { st.zonesBy = id; st.zonesSeen = null; say(); zones.refresh(); } }, text)) : [];
    const say = () => { hint.textContent = `Drag an end or the whole bar, or type a ${byVelocity() ? 'velocity' : 'key'}. A name opens its settings.`; for (const b of by) { const on = (b.dataset.by === 'velocity') === byVelocity(); b.classList.toggle('primary', on); b.setAttribute('aria-pressed', String(on)); } };
    say();
    card.append(h('div.zone-by', by.length ? h('div.row', { role: 'group', 'aria-label': 'Show the zones by' }, by) : null, hint), zones.el);
    return card;
  }
  /** A card's head: its title and the arrow that fold it. */
  function foldable(card, name) {
    const title = h('h2', name), fold = h('button.fold-btn', { type: 'button' }), flip = () => setFolded(card, name, !st.folded.has(foldKey(name)), true);
    card.prepend(h('div.card-head', title, fold));
    foldBtns.set(card, fold);
    fold.addEventListener('click', flip);
    title.addEventListener('click', flip);
    setFolded(card, name, st.folded.has(foldKey(name)), false);
    return card;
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
        header: (x, kind) => (x.header?.length ? h('div.params', x.header.map((p) => whole(control(p, undefined, kind === 'group' ? x.label : undefined)))) : null),
      });
      patterns.set(name, el);
      return el;
    };
    const keyed = found || info?.table || info?.pattern || info?.keyTable === false || g.host?.shell?.ux?.keyTables === false ? null : findKeyTable(ps.map(view), rows);
    if (info?.table) content = paramTable(ps);
    else if (keyed) {
      if (keyed.rows.length === 1) keyed.rows[0].name = name;
      wide = true;
      const others = ps.filter((p) => ![...keyed.used].some((x) => x.key === p.key));
      content = h('div.col', others.length ? cells(others.map((p) => control(p, name))) : null, keysTable(keyed, name));
    }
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
      // a row with none of its controls shown now is left out with its label (one that appears redraws the page: hiddenSig)
      const shownRows = rows.filter((r) => r.keys.some((k) => byKey.has(k)));
      // row labels longer than a number ("Sources", "Knob 1") get a column of their own width
      const words = shownRows.some((r) => String(r.label ?? '').length > 3);
      // rows of faders read as a panel: the row's name above it (the SHIFT row of a Nymphes), the faders in one line
      const faders = ps.some((p) => controlKind(view(p)) === 'fader');
      content = h('div.col.rows' + (faders ? '.fader-rows' : words ? '.word-labels' : ''), shownRows.map((r) => h('div.row.param-row', h('div.row-label', r.label),
        cells(r.keys.map((k) => byKey.get(k)).filter(Boolean).map((p) => control(p, name, typeof r.label === 'string' ? r.label : undefined)), faders))));
    } else content = cells(ps.map((p) => control(p, name)));
    const title = h('h2', name), fold = h('button.fold-btn', { type: 'button' });
    const card = h('div.card' + (wide || info?.wide ? '.wide' : ''), { 'data-card': name }, h('div.card-head', title, fold),
      typeof info?.note === 'function' ? graphNote(name, info.note) : info?.note ? shortNote(info.note) : null,
      draw ? (() => { const holder = h('div.card-draw'); drawn.set(name, { el: null, draw, holder }); paint(name); return holder; })() : null,
      content);
    const flip = () => setFolded(card, name, !st.folded.has(foldKey(name)), true);
    foldBtns.set(card, fold);
    fold.addEventListener('click', flip);
    title.addEventListener('click', flip);
    setFolded(card, name, st.folded.has(foldKey(name)), false);
    return card;
  }

  /**
   * Equal cards ("Row 01", "Row 02") as one card with a table: a row for each, a column for each setting.
   * spec: the section's rows {match: RegExp of the card names, title, head, note} or what rowtable.js found (with rest: the
   * names of the rows); list: [[card name, its settings]].
   */
  function rowsCard(spec, list) {
    const labels = new Map(list.flatMap(([name, ps]) => ps.map((p) => [p, columnOf(p, name)]))), rest = spec.rest ?? splitNames(list.map(([name]) => name)).rest;
    const cols = spec.cols ?? [...new Set((list.reduce((a, b) => (b[1].length > a[1].length ? b : a))[1].map((p) => labels.get(p))).concat([...labels.values()]))];
    const nameOf = (name) => sectionNames(st.section).find((f) => f.card === name), named = list.some(([name]) => nameOf(name));
    const card = foldable(h('div.card.wide', { 'data-card': spec.title }), spec.title);
    const cell = (p, name) => {
      if (!p) return h('td');
      const el = control(p, name, undefined, true), now = shortLabel(view(p).label, name);
      el.dataset.name = view(p).label.startsWith(name) ? view(p).label : `${name} ${view(p).label}`;
      if (now !== shortLabel(p.label, name)) el.classList.add('own-name'); // (this row names it in another way than the heading)
      return h('td', el);
    };
    card.append(...[spec.note ? shortNote(spec.note) : null, h(`div.table-wrap.rows-table${list.length > LONG ? '.long' : ''}${spec.scales ? '.scales' : ''}`, h('table.list',
      h('thead', h('tr', h('th', spec.head || ''), named ? h('th', 'Name') : null, cols.map((c) => h('th', c)))),
      h('tbody', list.map(([name, ps], i) => h('tr', h('th', { scope: 'row', 'data-part': name }, rest[i]), named ? h('td', nameOf(name) ? nameBox(nameOf(name), nfs.indexOf(nameOf(name)), { bare: true }) : null) : null, cols.map((c) => cell(ps.find((p) => labels.get(p) === c), name)))))))].filter(Boolean));
    return card;
  }

  /** A setting's name in a table of cards: without the card's own name or number ("Pad 3 Note": "Note"; "C#4 Pan": "Pan"). */
  const columnOf = (p, name) => shortLabel(String(p.label), name).replace(/^ +/, '');
  /** The equal cards of a tab that become tables (rowtable.js), by what the definition says: they do not come and go with a value. */
  let rowSets = null; // section -> [set]
  function rowSetsOf(key) {
    if (g.host?.shell?.ux?.rowTables === false || obj.rowTable === false) return [];
    const sec = sections?.find((x) => x.key === key);
    if (sec?.rows || sec?.rowTable === false) return [];
    if (!(rowSets ??= new Map()).has(key)) {
      const cards = new Map(), at = new Map((obj.layout || []).map((l) => [l.group, l]));
      for (const p of obj.params) {
        if (p.hidden || (sections && p.section !== undefined && p.section !== key) || inNameField(p) || (obj.layout && !at.has(p.group))) continue;
        if (!cards.has(p.group)) cards.set(p.group, []);
        cards.get(p.group).push(p);
      }
      const order = obj.layout ? obj.layout.map((l) => l.group).filter((name) => cards.has(name)) : [...cards.keys()];
      const own = (name, ps) => { const info = obj.groupInfo?.[name]; return ps.some((p) => p.control === 'fader' || p.control === 'drawbar') || !!graphsFor(name, ps, info) || !!stepsOf(ps[0], name, info); };
      const some = (name) => !!(/\d/.test(name) || name.length < 4);
      rowSets.set(key, order.length < LEAST_SCALES ? [] : findRowSets(order.filter(some).map((name) => ({ name, labels: cards.get(name).map((p) => columnOf(p, name)), info: obj.groupInfo?.[name], rows: at.get(name)?.rows, own: own(name, cards.get(name)) }))));
    }
    return rowSets.get(key);
  }

  /** The cards of a tab that hold one value for each key as one table (keytable.js mergeKeyCards). */
  function keysCard(m) {
    const title = m.title ?? sections?.find((x) => x.key === st.section)?.label ?? 'Keys';
    const card = foldable(h('div.card.wide', { 'data-card': title }), title);
    card.append(keysTable(m, title));
    return card;
  }

  // A card folds to its title: a click on the title or on the arrow in its head (css .card.folded). What is folded is
  // kept per device and object, by tab and card name. The controls of a folded card stay built: they follow changes
  // and come back as they are.
  const foldKey = (name) => `${sections && name !== ZONES ? st.section : ''}\n${name}`; // (the zones are one card on many tabs)
  const foldBtns = new WeakMap(); // card -> the arrow in its head
  function setFolded(card, name, folded, keep) {
    const btn = foldBtns.get(card) || null;
    card.classList.toggle('folded', folded);
    btn?.setAttribute('aria-expanded', String(!folded));
    btn?.setAttribute('aria-label', `${folded ? 'Open' : 'Fold'} ${name}`);
    btn?.setAttribute('title', folded ? 'Open this card' : 'Fold this card to its title');
    if (!keep) return;
    if (folded) st.folded.add(foldKey(name)); else st.folded.delete(foldKey(name));
    keepView({ folded: [...st.folded] });
  }

  // "On this page": the cards of a long page as a row of links under the tabs. A click (or Enter) brings the card
  // to the top, under the head, opens it when it is folded and puts the focus into it. Left and Right move along the
  // row; the row is one Tab stop. While the page scrolls, the link of the card at the top is marked.
  const INDEX_FROM = 6; // a page of more cards than this gets the row
  let indexEl = null;
  let indexLinks = []; // [card, link]
  let indexCur = null;
  let indexTick = 0;
  const scrollerOf = (el) => {
    if (typeof getComputedStyle !== 'function') return null;
    for (let n = el?.parentNode; n && n.nodeType === 1; n = n.parentNode) if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return n;
    return typeof document !== 'undefined' ? document.scrollingElement : null;
  };
  /** Where the bar's lower edge is while it sticks (the top a card is scrolled to). */
  const underBar = (sc) => (sc?.getBoundingClientRect?.().top || 0) + (parseFloat(getComputedStyle(sc).paddingTop) || 0) + (parseFloat(getComputedStyle(barEl).top) || 0) + barEl.offsetHeight + 10; // (what sticks is held inside the padding)
  function goCard(card) {
    if (card.classList.contains('folded')) setFolded(card, card.getAttribute('data-card'), false, true);
    const sc = scrollerOf(body);
    if (sc && card.getBoundingClientRect) sc.scrollBy({ top: card.getBoundingClientRect().top - underBar(sc), behavior: 'smooth' });
    focusIn(card.childNodes[card.childNodes.length - 1])?.focus?.({ preventScroll: true });
  }
  function markIndex() {
    indexTick = 0;
    if (!alive || !indexEl?.parentNode || !indexLinks.length || !barEl.getBoundingClientRect) return;
    const top = barEl.getBoundingClientRect().bottom + 12;
    const cur = (indexLinks.find(([card]) => card.getBoundingClientRect().bottom > top) || indexLinks[indexLinks.length - 1])[1];
    if (cur === indexCur) return;
    indexCur?.removeAttribute('aria-current');
    cur.setAttribute('aria-current', 'true');
    indexCur = cur;
    const box = cur.parentNode; // (the row of links scrolls sideways by itself: keep the marked one in view)
    if (box?.scrollTo && (cur.offsetLeft < box.scrollLeft || cur.offsetLeft + cur.offsetWidth > box.scrollLeft + box.clientWidth)) box.scrollTo({ left: cur.previousSibling?.offsetLeft || 0 }); // (with the one before it, whole)
  }
  const onIndexScroll = () => { if (!indexTick && indexEl?.parentNode && typeof requestAnimationFrame === 'function') indexTick = requestAnimationFrame(markIndex); };
  let indexWatched = false;
  function drawIndex(cards) {
    const list = cards && cards.length > INDEX_FROM ? cards.filter((c) => c.getAttribute?.('data-card')) : [];
    indexLinks = [];
    indexCur = null;
    if (list.length <= INDEX_FROM) { if (indexEl?.parentNode) indexEl.remove(); return; }
    indexEl ??= h('nav.page-index', { 'aria-label': 'On this page' });
    const move = (ev, i) => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); goCard(list[i]); return; }
      const to = ev.key === 'ArrowRight' ? i + 1 : ev.key === 'ArrowLeft' ? i - 1 : ev.key === 'Home' ? 0 : ev.key === 'End' ? list.length - 1 : -1;
      if (to < 0 || to >= list.length || to === i) return;
      ev.preventDefault();
      indexLinks[i][1].setAttribute('tabindex', '-1');
      indexLinks[to][1].setAttribute('tabindex', '0');
      indexLinks[to][1].focus?.();
    };
    const links = list.map((card, i) => {
      const a = h('a.index-link', { role: 'link', tabindex: i ? -1 : 0, onclick: () => goCard(card), onkeydown: (ev) => move(ev, i) }, card.getAttribute('data-card'));
      indexLinks.push([card, a]);
      return a;
    });
    const all = (folded) => { for (const card of list) setFolded(card, card.getAttribute('data-card'), folded, false); for (const card of list) { const k = foldKey(card.getAttribute('data-card')); if (folded) st.folded.add(k); else st.folded.delete(k); } keepView({ folded: [...st.folded] }); };
    clear(indexEl).append(h('span.index-label', 'On this page'), h('div.index-links', links),
      h('button.btn.small.ghost', { type: 'button', title: 'Fold every card of this page to its title', onclick: () => all(true) }, 'Fold all'),
      h('button.btn.small.ghost', { type: 'button', title: 'Open every card of this page', onclick: () => all(false) }, 'Unfold all'));
    if (indexEl.parentNode !== barEl) barEl.append(indexEl);
    if (!indexWatched && typeof document !== 'undefined' && document.addEventListener) {
      indexWatched = true;
      document.addEventListener('scroll', onIndexScroll, { capture: true, passive: true });
      offs.push(() => document.removeEventListener('scroll', onIndexScroll, { capture: true }));
    }
    onIndexScroll();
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

  function targetSelect(options = obj.target?.options(g.ctx)) {
    const t = obj.target;
    if (!t) return null;
    const sel = h('select', {
      title: t.title || '',
      onchange: () => { panel?.settle?.(); t.set(sel.value); g.loadedKeys?.delete(obj.key); render(); if (g.connected) fetchObject(); },
    }, options.map(([v, l]) => h('option', { value: v, selected: String(v) === String(t.value()) }, l)));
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
  function nameCards(key, inTable = new Set()) {
    const list = sectionNames(key).filter((f) => !inTable.has(f.card)); // (a name in a table of rows stands there)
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
      try { g.setObjectData(obj.key, d, { edit: true, key: `name${i || ''}`, sent: (!obj.notLive && !!nf.send && !!g.connected) || !!obj.liveLink?.(g) }); } finally { st.naming = false; }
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
  // ---- The buttons of the head (UI stage 4, entry 5; UX U6). One line, in tiers, from the left:
  //   the target list, "Get from device" (the one filled button), the whole send, "Store" of the slot list, the
  //   definition's own actions, the menu "Library" (the Head Library and files), "More" (what found no room), and
  //   after a rule the actions that remove data (red).
  // What does not fit in the line goes into "More": the red actions first, then the definition's own from the last
  // one (action.pin: after the others), then Store and the send. A button in a menu is the same element with the
  // same text: a key or a test finds and presses it there. In a head with very little room "Get from device" is
  // "Get" and the menus are their icons (class tight).
  let headParts = null; // of the head drawn last
  const headFit = { sig: '', w: -1, out: 0, tight: false }; // the last fit (the head is drawn after every change: measured once)
  let headW = 0; // the width of the head, from the watcher below (0: not laid out yet)
  let headStore = null; // the head's "Store": presses the one of the slot list
  let soundActs = null; // the Head Library, copy and paste (soundmenu.js): made once, false where the page has none
  // The head is drawn again after every change of a setting. What stays the same is made once: an icon costs more
  // than its button, and a menu with its items more than both.
  const headIcons = new Map();
  const headIcon = (name, at = name) => { let e = headIcons.get(at); if (!e) headIcons.set(at, e = icon(name)); return e; };
  let headLib; // {menu} "Library" or "File", or {one}: the page's only file button (or null)
  let headMore = null; // the menu "More"
  let headRow = null; // the row of the title, the name boxes and the buttons
  /** What the page writes after its title: the name of what it holds (where no name box shows it), and the density. */
  function headSig() {
    let density = '';
    try { density = document.documentElement.dataset?.density || ''; } catch { density = ''; }
    return `${density}\u0001${obj.name && !nf ? obj.name(data()) : ''}\u0001${headNames.length}`;
  }
  function headButtons() {
    const what = obj.label.toLowerCase(), model = g.entry.model;
    const own = (obj.actions || []).filter((a) => !a.available || a.available(g));
    const targets = obj.target ? obj.target.options(g.ctx) : null;
    // what the buttons show, as a text: while it is the same, the buttons of the head drawn before stay in the page
    const cant = (needs) => (!needs || !g.cannot || g.can(needs) ? '' : String(g.cannot(needs)));
    const key = [
      canFetch(obj) ? `get\u0002${cant(obj.needs)}` : '',
      obj.sendAll ? `${obj.sendAll.label}\u0002${obj.sendAll.title || ''}\u0002${cant(obj.sendAll.needs ?? obj.needs)}` : '',
      ...own.map((a) => `${a.label}\u0002${a.disabled?.(g) || ''}\u0002${a.title || ''}\u0002${cant(a.needs)}`),
      targets ? `${obj.target.value()}\u0002${targets.map(([v, l]) => `${v}\u0003${l}`).join('\u0002')}` : '',
    ].join('\u0001');
    if (headParts && headParts.key === key) {
      const sig = `${key}\u0001${headSig()}`;
      if (sig !== headParts.sig) { headParts.sig = sig; headFit.sig = ''; } // (the title takes another width: fitHead() measures again)
      return headParts.acts;
    }
    sendBtn = null;
    getBtn = null;
    sendActs.length = 0;
    getBtn = canFetch(obj) ? h('button.btn.primary', gate(obj.needs, { onclick: fetchObject, title: `Read the ${what} from the ${model} (${MOD}+G)` }), headIcon('download'), h('span', 'Get', h('span.wide-only', ' from device'))) : null;
    sendBtn = obj.sendAll ? h('button.btn', gate(obj.sendAll.needs ?? obj.needs, { onclick: sendWhole, title: obj.sendAll.title ? `${obj.sendAll.title} (${MOD}+Enter)` : `${MOD}+Enter` }), headIcon('paper-plane'), obj.sendAll.label) : null;
    // the slot list's Store, also in the head (U6): not where the definition has a store or write button of its own
    const ownStore = /^(Store|Write)\b/.test(obj.sendAll?.label || '') || own.some((a) => /^(Store|Write)\b/.test(a.label));
    if (obj.slots && !ownStore) headStore ??= h('button.btn', { hidden: true, onclick: () => sl?.card?.store?.click() }, icon('floppy-disk'), 'Store...');
    else headStore = null;
    const flow = []; // {el, kind: 'send' | 'store' | 'own' | 'danger', pin}
    if (sendBtn) flow.push({ el: sendBtn, kind: 'send' });
    if (headStore) flow.push({ el: headStore, kind: 'store' });
    const reds = [];
    for (const a of own) {
      const why = a.disabled?.(g) || null;
      // an action that removes data is drawn as one: action.danger, or a label that starts with such a word
      const danger = a.danger ?? /^(Delete|Erase|Format|Initiali[sz]e)\b/.test(a.label);
      // action.sends: run() gives true when the object went to the unit as the editor shows it
      const run = () => Promise.resolve(a.run(api)).then((r) => { if (a.sends === true && r === true && E && alive) { noteSent(E, data()); paintState(); } }).catch((err) => g.error(err, a.label));
      const btn = h('button.btn' + (danger ? '.danger' : ''), gate(a.needs, { title: why || a.title || '', disabled: !!why, onclick: run }), a.icon ? headIcon(a.icon, a) : null, a.label);
      if (a.sends === true) sendActs.push(btn);
      (danger ? reds : flow).push({ el: btn, kind: danger ? 'danger' : 'own', pin: !!a.pin });
    }
    flow.push(...reds);
    // the Head Library, copy and paste, files: one menu (one plain button when there is one thing only)
    if (headLib === undefined) {
      soundActs = obj.params?.length && obj.mainlib !== false && g.host?.shell?.mainLibrary ? soundMenu(g, obj, data, { load: !!obj.init && !obj.readOnly }) : false;
      const files = [
        obj.toSyx ? h('button.btn', { onclick: exportSyx }, icon('file-export'), 'Export .syx') : null,
        obj.fromSyx ? h('button.btn', { onclick: importSyx }, icon('file-import'), 'Import .syx') : null,
      ].filter(Boolean);
      const groups = [...(soundActs ? soundActs.groups : []), files].filter((x) => x.length);
      headLib = groups.flat().length > 1
        ? { menu: menuButton(soundActs ? 'Library' : 'File', { icon: icon(soundActs ? 'book' : 'file'), title: soundActs ? 'The Head Library, copy and paste, files on this computer' : 'Files on this computer', onOpen: soundActs ? soundActs.sync : null })
          .set(groups.flatMap((x, i) => (i ? [menuRule(), ...x] : x))) }
        : { one: files[0] || null };
    }
    const lib = headLib.menu || null;
    if (headLib.one) flow.splice(flow.length - reds.length, 0, { el: headLib.one, kind: 'own' });
    const more = headMore ??= menuButton('More', { icon: icon('ellipsis-vertical'), title: 'More actions' });
    const target = targetSelect(targets);
    const acts = h('div.obj-actions');
    // what goes first when the line is too short
    const rank = { danger: 0, own: 1, store: 3, send: 4 };
    const drop = flow.map((x, i) => ({ x, i, r: x.kind === 'own' && x.pin ? 2 : rank[x.kind] })).sort((a, b) => a.r - b.r || b.i - a.i).map((e) => e.x);
    const sig = `${key}\u0001${headSig()}`;
    headParts = { key, acts, target, flow, drop, lib, more, sig };
    syncHeadStore(false);
    // placed once: by the fit kept for this head and width, else all in the line until fitHead() has measured
    const keptFit = headFit.sig === sig && headFit.w === headW;
    placeHead(keptFit ? headFit.out : 0, keptFit && headFit.tight);
    return acts;
  }
  /** The head's buttons with `out` of them (in the order of headParts.drop) in "More". */
  function placeHead(out, tight) {
    const P = headParts;
    const gone = new Set(P.drop.slice(0, out));
    const row = P.flow.filter((x) => !gone.has(x)), menu = P.flow.filter((x) => gone.has(x));
    for (const x of row) x.el.removeAttribute('role');
    const calm = row.filter((x) => x.kind !== 'danger'), red = row.filter((x) => x.kind === 'danger');
    if (P.more.el.parentNode && P.more.el.parentNode !== P.acts) P.more.el.remove(); // (out of the head drawn before: its items join the page once)
    P.more.set([...menu.filter((x) => x.kind !== 'danger').map((x) => x.el), menu.length ? menuRule() : null, ...menu.filter((x) => x.kind === 'danger').map((x) => x.el)]);
    P.acts.classList.toggle('tight', !!tight);
    clear(P.acts).append(P.target, getBtn, calm.map((x) => x.el), P.lib?.el, P.more.el, red.length ? h('span.act-rule', { 'aria-hidden': 'true' }) : null, red.map((x) => x.el));
  }
  /** One line of buttons: from the last fit of the same head, or measured (one or two layouts of the head). */
  function fitHead() {
    const P = headParts;
    if (!P || !headW || !P.flow.length) return;
    if (headFit.sig === P.sig && headFit.w === headW) return; // (placed by headButtons())
    const GAP = 6;
    const wide = (el) => (el && !el.hidden ? Math.ceil(el.getBoundingClientRect().width) + GAP : 0);
    const measure = (tight) => {
      placeHead(0, tight);
      P.more.el.hidden = false; // (counted while something must go)
      P.acts.classList.add('measure');
      const room = P.acts.clientWidth;
      const fixed = wide(P.target) + wide(getBtn) + wide(P.lib?.el), moreW = wide(P.more.el);
      const ws = new Map(P.flow.map((x) => [x, wide(x.el) + (x === P.flow.find((y) => y.kind === 'danger') ? 13 : 0)])); // (the rule before the red ones)
      P.acts.classList.remove('measure');
      P.more.el.hidden = true;
      let total = fixed - GAP;
      for (const w of ws.values()) total += w;
      let out = 0;
      if (total > room) { total += moreW; while (out < P.drop.length && total > room) total -= ws.get(P.drop[out++]); }
      return { room, out, fits: total <= room };
    };
    let fit = measure(false), tight = false;
    if (!fit.room) return; // not laid out (a hidden page)
    if (!fit.fits || fit.out > P.drop.filter((x) => x.kind === 'danger' || x.kind === 'own').length) {
      // the send or Store would go, or nothing fits: the short forms first
      const t = measure(true);
      if (t.out < fit.out || !fit.fits) { fit = t; tight = true; }
    }
    Object.assign(headFit, { sig: P.sig, w: headW, out: fit.out, tight });
    placeHead(fit.out, tight);
  }
  /** The head's Store follows the slot list's Store: shown, enabled and named as that one. */
  function syncHeadStore(refit = true) {
    const b = headStore, from = sl?.card?.store;
    if (!b) return;
    const was = b.hidden;
    b.hidden = !from || from.hidden;
    b.disabled = !from || from.disabled;
    b.setAttribute('title', from?.getAttribute('title') || '');
    if (refit && was !== b.hidden && headParts) { headFit.sig = ''; fitHead(); }
  }

  /** The page head drawn again. keep false: nothing typed is kept (the name box's own change draws it). */
  function renderHead(keep = true) {
    const put = keep ? holdTyping([stick, head]) : null;
    try { drawHead(); } finally { put?.(); }
  }
  function drawHead() {
    // a change made behind the page (an action of the definition, what a setting's `after` derives): a step, or a
    // part of the step of the control that was moved just now
    if (E) noteChange(E, data(), lastEdit && clockNow() - lastEdit.at < 100 ? lastEdit.key : null, !obj.notLive);
    const name = nf ? null : obj.name?.(data());
    // more than two name boxes (a combo and its parts) get a row of their own under the title and the buttons
    const ownRow = headNames.length > 2;
    const warned = typeof obj.warning === 'function' ? obj.warning(g.ctx) : obj.warning; // it may say that nothing goes live
    // (the state line is the same element in the head drawn again: a button of it that has the focus keeps it)
    const stateFocus = stateEl && typeof document !== 'undefined' ? ['undo', 'redo', 'compare'].find((k) => stateEl[k] === document.activeElement) : null;
    // (a menu of the head that is open stays open in the head drawn again, with the focus on its item: the unit may
    // send values at any time. The menus are the same elements in every head of this page.)
    const panels = () => [headParts?.lib?.panel, headParts?.more.panel].filter(Boolean);
    const menuItem = typeof document !== 'undefined' && panels().includes(document.activeElement?.parentNode) ? document.activeElement.textContent : null;
    const acts = headButtons();
    const lead = [h('h1', obj.label, name ? h('span.obj-name', `  ${name}`) : null, objBadge()), ...(ownRow ? [] : headNames.map((f) => nameBox(f, nfs.indexOf(f))))];
    const line = stateLine();
    if (headRow && headRow.parentNode === stick && acts.parentNode === headRow && (!line || line.parentNode === stick)) {
      // the same buttons: they and the state line stay in the page, the title and the name boxes are put before them
      while (headRow.firstChild && headRow.firstChild !== acts) headRow.firstChild.remove();
      for (const x of lead) headRow.insertBefore(x, acts);
    } else {
      headRow = h('div.row.obj-head', lead, acts);
      clear(stick).append(headRow, line);
    }
    fitHead();
    if (menuItem !== null && !panels().includes(document.activeElement?.parentNode)) panels().flatMap((p) => [...p.childNodes]).find((x) => x.textContent === menuItem && !x.disabled)?.focus?.({ preventScroll: true });
    paintState();
    if (stateFocus && !stateEl[stateFocus].disabled) stateEl[stateFocus].focus?.({ preventScroll: true });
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
  let tabsMarked = false; // the tabs carry "Changed only" marks
  /** Another section, picked by the person (a tab, the list, Alt+Left / Alt+Right). */
  function pickSection(key) { if (key === st.section) return; st.section = key; keepView({ section: key }); st.entered = true; render(); }
  function sectionBar(list = sections) {
    if (!sections || sections.length < 2) return null; // (one section: a lone tab says nothing)
    const pick = pickSection;
    const title = leftOutTitle(list);
    const marked = markNow?.size || differNow ? new Set(list.filter((x) => differsIn(markNow, x.key)).map((x) => x.key)) : null; // (the tabs with a setting that differs)
    const keys = `${ALT}+Left, ${ALT}+Right: the one before, the next one`;
    if (sections.length > (obj.maxTabs ?? 12)) {
      const sel = h('select', { onchange: () => pick(sel.value) }, list.map((x) => h('option', { value: x.key, selected: x.key === st.section }, marked?.has(x.key) ? `${x.label} (changed)` : x.label)));
      return h('div.row.section-bar', { title: title ? `${title}\n${keys}` : keys }, h('span.muted', obj.sectionLabel || 'Section'), sel);
    }
    const sig = list.map((x) => x.key).join('\n');
    if (!tabs || sig !== tabsSig) {
      tabsSig = sig;
      tabs = h('wa-tab-group.section-tabs', { active: st.section, 'aria-label': obj.sectionLabel || 'Sections' },
        list.map((x) => h('wa-tab', { panel: x.key }, x.label)));
      const own = tabs;
      tabs.addEventListener('wa-tab-show', (ev) => { if (ev.target === own && ev.detail?.name) pick(ev.detail.name); });
    } else if (tabs.getAttribute('active') !== st.section) tabs.setAttribute('active', st.section);
    tabs.setAttribute('title', title ? `${title}\n${keys}` : keys);
    if (marked || tabsMarked) { // a dot on each tab that holds a setting which differs (css wa-tab[data-differs])
      for (const t of tabs.childNodes || []) { if (!t.setAttribute) continue; if (marked?.has(t.getAttribute('panel'))) t.setAttribute('data-differs', ''); else t.removeAttribute('data-differs'); }
      tabsMarked = !!marked;
    }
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
    if (st.found) keepFound();
  }

  // The search (Ctrl+K, js/shell/search.js): go to one setting. Its tab, its card open, the control in view with the
  // focus and a mark. A setting drawn another way (a step grid, a page of the definition's own): its card, or its tab.
  const cardOf = (group) => [...(body.querySelectorAll?.('[data-card]') || [])].find((c) => c.getAttribute('data-card') === String(group)) || null;
  function focusParam(key, section) {
    const p = paramByKey.get(key);
    if (!p) return false;
    if (changedOnly()) toggleDiffer(); // (the setting may be one that is not shown now)
    const to = p.section ?? section;
    if (to !== undefined && sections?.some((x) => x.key === to)) pickSection(to);
    st.found = { key, at: Date.now() };
    const el = shownControls.get(key), card = el?.closest?.('[data-card]') || cardOf(p.group);
    if (card?.classList.contains('folded')) setFolded(card, card.getAttribute('data-card'), false, true);
    if (el) return showControl(el);
    return card ? showControl(card.childNodes[card.childNodes.length - 1], { mark: card }) : false;
  }
  /** The page was drawn again just after (its first read came in): the setting asked for keeps its focus and mark. */
  function keepFound() {
    const { key, at } = st.found, el = shownControls.get(key), now = typeof document !== 'undefined' ? document.activeElement : null;
    const moved = now && now !== document.body && !el?.contains?.(now); // (the person went on to something else)
    if (!el || moved || Date.now() - at > 10000) { st.found = null; return; }
    const left = MARK_MS - (Date.now() - at);
    if (!el.contains?.(now)) focusIn(el)?.focus?.({ preventScroll: left <= 0 });
    markFound(el, left);
  }
  /** The page's own buttons for the search: by name; one that is off now says so (off). */
  function pageActions() {
    if (soundActs) soundActs.sync?.();
    return [...(stick.querySelectorAll?.('button') || [])]
      .filter((b) => !b.hidden && !b.classList.contains('menu-btn') && !barEl.contains(b) && b.textContent.trim())
      .map((b) => ({ label: b.textContent.trim().replace(/\s+/g, ' '), where: (b.title || '').split('\n')[0], icon: b.querySelector('wa-icon')?.getAttribute('name') || 'circle', off: b.disabled, run: () => b.click() }));
  }
  function drawPage() {
    stopRanges();
    // (the picture of the zones is put back as it is: an end that is held keeps the focus)
    const inZones = typeof document !== 'undefined' && zones?.el.contains?.(document.activeElement) ? document.activeElement : null;
    const back = keepTables();
    try { drawBody(); } finally { if (inZones?.isConnected && document.activeElement !== inZones) inZones.focus?.({ preventScroll: true }); }
    back();
  }
  /** Before the same tab is drawn again (a choice showed or hid settings): where its tables are scrolled to, and the box in use in one. */
  let drawnTab = null;
  function keepTables() {
    const same = drawnTab === st.section, tables = () => [...(body.querySelectorAll?.('.rows-table') || [])], at = same ? tables().map((t) => [t.scrollTop, t.scrollLeft]) : [];
    const now = same && typeof document !== 'undefined' ? document.activeElement : null, key = now?.closest?.('.rows-table') ? [...shownControls].find(([, el]) => el.contains?.(now))?.[0] : null;
    return () => {
      drawnTab = st.section;
      if (at.some(([y, x]) => y || x)) tables().forEach((t, i) => { if (at[i]) [t.scrollTop, t.scrollLeft] = at[i]; });
      const el = key ? shownControls.get(key) : null;
      if (el?.closest?.('.rows-table') && !el.contains(document.activeElement)) focusIn(el)?.focus?.({ preventScroll: true });
    };
  }
  function drawBody() {
    panel?.sync?.();
    packing?.disconnect();
    packing = null;
    const entered = !!st.entered; // another section was picked: its cards fade in
    st.entered = false;
    drawHead();
    if (indexEl?.parentNode) drawIndex(null); // (a page without cards of settings has no index; the cards bring it back)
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
    differNow = changedOnly() ? differKeys() : null;
    markNow = differNow || (E ? differKeys() : null); // (an unchanged sound: one compare of its bytes)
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
      if (zoneList().length > 1) body.append(zoneCard());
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
    // "Changed only": the cards with a setting that differs from the sound as read. A card that was shown stays
    // until the next load, undo or compare, another tab or the switch: it does not go while a control of it is moved.
    if (differNow) {
      if (!st.differCards || st.differCards.section !== st.section) st.differCards = { section: st.section, groups: new Set() };
      for (const [name, ps] of groups) if (ps.some((p) => differNow.has(p.key))) st.differCards.groups.add(name);
      for (const name of [...groups.keys()]) if (!st.differCards.groups.has(name)) groups.delete(name);
    }
    const layout = obj.layout || [...groups.keys()].map((group) => ({ group }));
    const rowSpec = g.host?.shell?.ux?.rowTables === false ? null : sections?.find((x) => x.key === st.section)?.rows;
    const inRows = rowSpec ? layout.map((l) => l.group).filter((name) => groups.get(name) && rowSpec.match.test(name)) : [];
    const merged = g.host?.shell?.ux?.keyTables === false ? [] : mergeKeyCards(layout.filter((l) => groups.get(l.group)).map((l) => ({ name: l.group, params: groups.get(l.group).map(view), info: obj.groupInfo?.[l.group] })));
    const mergedAt = new Map(merged.flatMap((m) => m.names.map((name, i) => [name, i ? null : m])));
    const setAt = new Map();
    for (const s of rowSetsOf(sections ? st.section : undefined)) {
      const names = s.names.filter((name) => groups.get(name) && !mergedAt.has(name));
      if (!names.length) continue;
      let title = s.title ?? sections?.find((x) => x.key === st.section)?.label ?? obj.label;
      if (groups.has(title)) title = `${s.head || title} settings`; // (another card has this name)
      names.forEach((name, i) => setAt.set(name, i ? null : { spec: { ...s, title, rest: names.map((n) => s.rest[s.names.indexOf(n)]) }, names }));
      inRows.push(...names);
    }
    const cards = layout.map((l) => (setAt.has(l.group) ? (setAt.get(l.group) ? rowsCard(setAt.get(l.group).spec, setAt.get(l.group).names.map((name) => [name, groups.get(name)])) : null) : mergedAt.has(l.group) ? (mergedAt.get(l.group) ? keysCard(mergedAt.get(l.group)) : null) : rowSpec && inRows.length > 1 && inRows.includes(l.group) ? (l.group === inRows[0] ? rowsCard(rowSpec, inRows.map((name) => [name, groups.get(name)])) : null)
      : groups.get(l.group) ? groupCard(l.group, groups.get(l.group), l.rows, l.wide) : null)).filter(Boolean);
    if (!differNow && (obj.zones?.count || zonesOf(obj).length)) {
      const list = zoneList(), own = new Set(list.flatMap((z) => [z.low, z.high])), at = list.length > 1 ? cards.findIndex((c) => { const name = c.getAttribute('data-card'), rows = [...setAt.values()].find((x) => x?.spec.title === name); return (rows ? rows.names : [name]).some((n) => groups.get(n)?.some((p) => own.has(p))); }) : -1;
      if (at >= 0) cards.splice(at, 0, zoneCard());
    }
    if (!differNow) cards.push(...nameCards(sections ? st.section : undefined, new Set(inRows.length > 1 ? inRows : [])));
    for (const key of markNow || []) setMark(key, true);
    if (differNow && !cards.length) {
      const origin = E.fromUnit ? 'read' : E.kept ? 'kept' : 'loaded';
      body.append(h('div.notice.row', h('span', differNow.size && sections ? `No setting on this tab differs from the ${obj.label.toLowerCase()} as ${origin}. A dot marks the tabs with settings that differ.`
        : `No setting differs from the ${obj.label.toLowerCase()} as ${origin}.`), h('button.btn.small', { onclick: toggleDiffer }, 'Show all settings')));
    }
    // only when no section has anything to draw (the others are left out of the section list)
    if (!cards.length && sections && !differNow) body.append(h('div.notice', obj.emptySection?.(st.section, d) || 'Nothing in this section applies to the current settings.'));
    // a card alone between wide cards (or alone on the page) takes two columns where the grid has them (css .multi > .lone)
    const isWide = (c) => !!c && c.classList.contains('wide');
    cards.forEach((c, i) => { if (!isWide(c) && (i === 0 || isWide(cards[i - 1])) && (i === cards.length - 1 || isWide(cards[i + 1]))) c.classList.add('lone'); });
    const grid = h('div.grid.cols-' + (obj.cols || 3) + (entered ? '.enter' : ''), cards);
    const memoKey = sections ? st.section : '';
    if (!packMemo.has(memoKey)) packMemo.set(memoKey, {});
    packing = packCards(grid, packMemo.get(memoKey)); // short cards leave no empty boxes (no layout to measure: the plain grid)
    if (cards.length > INDEX_FROM) drawIndex(cards); // (before the cards are on the page: one layout)
    body.append(grid);
    packing.pack(); // now, not at the next frame: what follows (the place the page was scrolled to) needs the heights
    if (obj.slots) renderSlots();
  }

  // sendAll.question (opt-in): a send that writes into the unit's memory asks first
  async function sendWhole() {
    panel?.settle?.();
    const q = obj.sendAll.question?.(data(), g.ctx);
    if (q && !(await confirmDialog(obj.sendAll.label, q, obj.sendAll.label, true))) return;
    if (q && g.def?.beforeWrite && !(await beforeWrite(g, obj, asList(obj.sendAll.build(data(), g.ctx))))) return;
    const whole = asList(obj.sendAll.build(data(), g.ctx)), answer = tellRefusedSend(g, whole);
    send(whole);
    answer.sent();
    st.wholeSent = true; // a failure of this send offers "Try again" (the same call, with its question)
    if (E) noteSent(E, data());
    panel?.sent?.();
    renderHead(); // a warning can depend on what was sent (DEQ7: the memory it plays)
  }

  // ------------------------------------------------------------ undo, redo, compare and the state line (edits.js)
  // Under the head row: what the editor holds against the unit ("As read", "Changed", "Changed, not sent" ...), Undo,
  // Redo and Compare. A step is one move of one control; a read, a slot opened with Edit, a file and a library sound
  // are steps too, so nothing is lost when one of them replaces the sound.
  const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '') ? 'Cmd' : 'Ctrl';
  let sendBtn = null; // the head's whole send: marked while the unit does not hold what the editor shows
  let getBtn = null; // the head's "Get from device" (the key Ctrl+G presses it)
  const ALT = MOD === 'Cmd' ? 'Option' : 'Alt';
  const sendActs = []; // and the actions that send the object (action.sends)
  const waiting = waits(obj); // changes always wait for a send: undo, redo and compare change the editor only
  const tracked = knowsSends(obj); // false: changes wait for a send that the page does not know of
  let stateEl = null; // the parts of the state line
  let lastEdit = null; // {key, at}: the control moved last (what its change brings with it joins its step)
  // One gesture of the pointer (an end of a zone, a dial, the point of an envelope, steps drawn in a grid) is one undo step.
  const letGo = () => holding(false);
  function holding(on) {
    E?.H.hold(on);
    if (typeof window !== 'undefined') for (const type of ['pointerup', 'pointercancel', 'blur']) window[on ? 'addEventListener' : 'removeEventListener']?.(type, letGo);
  }
  body.addEventListener?.('pointerdown', () => holding(true), true);
  const clockNow = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  /** A change of the data made on this page: a step. sent false: the unit was not told. */
  function edited(key, sent) {
    if (!E) return;
    lastEdit = { key, at: clockNow() };
    noteChange(E, data(), key, sent, lastEdit.at);
    remark(key);
    paintState();
  }
  // "Changed only" (U8 part 4): the switch of the state line. On: the page shows the cards that hold a setting which
  // differs from the sound as read (with Compare on: the edited version against it), those settings are marked, and
  // a dot marks the tabs that hold one. Kept for this session of the device, with the page's other view state.
  let differNow = null; // the keys of the settings that differ, while the switch is on and the page is drawn
  // On every page with an edit history: the settings that differ from the sound as read carry a mark (css .differs),
  // a dial and a fader also the value they had (setBase), and their tab a dot. With the switch on, the same set.
  let markNow = null;
  let unreadShown = false; // the body is drawn grey: default values of a sound that can be read (css [data-unread])
  /** Mark the control of setting `key`, or take its mark away. */
  function setMark(key, on) {
    if (on) markNow.add(key); else markNow.delete(key);
    const el = shownControls.get(key);
    if (!el?.classList || el.classList.contains('differs') === on) return;
    el.classList.toggle('differs', on);
    if (!el.setBase) return;
    let was = null;
    if (on) { const p = paramByKey.get(key); try { was = readParam(E.base, p.dynamic ? { ...p, ...p.dynamic(E.base, g.ctx) } : p); } catch { was = null; } }
    el.setBase(typeof was === 'number' ? was : null);
  }
  /** The mark of one setting again after its value changed; the dot of the tab shown follows. */
  function remark(key) {
    if (!markNow) return;
    const p = paramByKey.get(key);
    if (!p) return;
    const had = markNow.has(key), on = differs(p, E.base, data());
    if (on || had) setMark(key, on);
    if (on === had || !tabs || !sections) return;
    const dot = differsIn(markNow, st.section);
    for (const t of tabs.childNodes || []) if (t.getAttribute?.('panel') === st.section) { if (dot) t.setAttribute('data-differs', ''); else t.removeAttribute('data-differs'); }
    if (dot) tabsMarked = true;
  }
  const canDiffer = !!E && !(obj.kit && !obj.kit.section);
  const changedOnly = () => canDiffer && !!st.changedOnly;
  /** True when setting p has another value in b than in a. */
  function differs(p, a, b) {
    try {
      const vb = p.dynamic ? { ...p, ...p.dynamic(b, g.ctx) } : p;
      if (vb.hidden) return false;
      return readParam(b, vb) !== readParam(a, p.dynamic ? { ...p, ...p.dynamic(a, g.ctx) } : p);
    } catch { return false; }
  }
  function differKeys() {
    const out = new Set();
    const a = E.base, b = E.compare ? E.compare.edited : data();
    if (sameBytes(a, b)) return out;
    for (const p of obj.params) if (!p.hidden && !inNameField(p) && differs(p, a, b)) out.add(p.key);
    return out;
  }
  /** True when section `key` holds a setting of `keys`. */
  const differsIn = (keys, key) => obj.params.some((p) => keys.has(p.key) && (p.section === undefined || p.section === key));
  function toggleDiffer() {
    st.changedOnly = !st.changedOnly;
    st.differCards = null;
    keepView({ changedOnly: st.changedOnly }, false);
    if (st.changedOnly && sections) { // the first tab with a setting that differs, when the one shown has none
      const keys = differKeys();
      if (!differsIn(keys, st.section)) { const to = (sectionsShown() || []).find((x) => differsIn(keys, x.key)); if (to) { st.section = to.key; st.entered = true; } }
    }
    render();
  }
  // the unit told of a step (tell.js): goes(), wholeOk(d), tell(from, to)
  const { goes, tell } = teller(g, obj, (out, key) => send(out, key));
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
  /** A page of the definition's own that keeps its steps itself (panel.state): the state line shows and drives them. */
  const own = () => (!E && panel?.state ? panel : null);
  function undo() { if (!E) { own()?.undo?.(); return; } if (E.compare) return; const x = stepBack(E, data()); if (x) put(x); else paintState(); }
  function redo() { if (!E) { own()?.redo?.(); return; } if (E.compare) return; const x = stepOn(E, data()); if (x) put(x); else paintState(); }
  /** Compare: the sound as read is shown (and heard); again: the edited version is back. */
  function compare() {
    if (!E) { own()?.compare?.(); return; }
    look(E, data());
    if (E.compare) { const x = E.compare.edited; E.compare = null; put(x); return; }
    if (sameBytes(data(), E.base)) { paintState(); return; }
    E.compare = { edited: Uint8Array.from(data()) };
    put(E.base);
  }
  // The version kept when the device was left (kept.js) is shown: when it was kept, in the person's own form
  function keptWhen(at) {
    const t = new Date(at || 0);
    if (!at || Number.isNaN(t.getTime())) return 'earlier';
    const time = t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return t.toDateString() === new Date().toDateString() ? `today, ${time}` : `${t.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}, ${time}`;
  }
  /** True when a page that is opened now reads its object: "Discard" then reads it in place of the kept version. */
  const readsNow = () => canFetch(obj) && !!g.connected && !g.job && !(g.can && !g.can(obj.needs)) && !g.loading.has(obj.key) && params.autoFetch !== false && obj.fetchOnOpen !== false;
  /**
   * Discard: the kept version goes, and the page is as one opened first. It reads the object where it does that at
   * open; a read that fails leaves the kept version. Else default values are shown. Nothing is sent. The kept
   * version stays a step of this session: Undo brings it back.
   */
  async function discard() {
    if (!E?.kept) return;
    if (readsNow()) { await fetchObject(); g.keepNow?.(); return; }
    const init = obj.init();
    noteDiscard(g, obj.key, init);
    g.objectData[obj.key] = init;
    g.loadedKeys?.delete(obj.key);
    g.keepNow?.();
    arrive();
  }
  function stateLine() {
    if (!E && !own()) return null;
    if (stateEl) return stateEl.row; // built once: the head is drawn often, and the icons are not made again
    const s = {
      chip: h('span.state-chip', { role: 'status' }),
      undo: h('button.btn.small', { title: `Take the last change back (${MOD}+Z)`, onclick: undo }, icon('rotate-right', { cls: 'flip-x' }), 'Undo'),
      redo: h('button.btn.small', { title: `Make the change again (${MOD}+Y)`, onclick: redo }, icon('rotate-right'), 'Redo'),
      compare: h('button.btn.small.toggle', { onclick: compare }, icon('eye'), 'Compare'),
      differ: canDiffer ? h('button.btn.small.toggle', { onclick: toggleDiffer }, icon('filter'), 'Changed only') : null,
      note: h('span.small.muted.state-note'),
      discard: E ? h('button.btn.small', { hidden: true, onclick: () => discard().catch((err) => g.error(err, 'Discard')) }, icon('trash'), 'Discard') : null,
    };
    s.row = h('div.row.obj-state', s.chip, s.undo, s.redo, s.compare, s.differ, s.note, s.discard);
    stateEl = s;
    return s.row;
  }
  /** What the state line shows: from the edit state, or from a panel that keeps its steps itself. */
  function stateNow() {
    const d = data();
    if (E) return { c: stateChip(E, d, { loaded: loaded(), readable: canFetch(obj), tracked }), fromUnit: E.fromUnit, kept: E.kept, comparing: !!E.compare, stored: E.stored?.label,
      canUndo: !E.compare && E.H.canUndo, canRedo: !E.compare && E.H.canRedo, changed: isChanged(E, d), heard: goes() };
    const p = own().state();
    return { c: chipFor({ compare: !!p.compare, fromUnit: !!p.fromUnit, changed: !!p.changed, unsent: !!p.unsent, loaded: loaded(), readable: canFetch(obj) }), fromUnit: !!p.fromUnit, comparing: !!p.compare,
      canUndo: !!p.canUndo, canRedo: !!p.canRedo, changed: !!p.changed, heard: goes() && !p.unsent };
  }
  /** The mark on what sends the object, while the unit is known not to hold it. */
  function markSends(unsent = stateEl?.chip.classList.contains('unsent')) {
    sendBtn?.classList.toggle('attn', !!unsent);
    for (const b of sendActs) b.classList.toggle('attn', !!unsent);
    if (waiting && !obj.sendAll && !sendActs.length) sl?.card?.store?.classList.toggle('attn', !!unsent); // a slot's Store is the send
  }
  /** The state line (and the mark on the send button) as the data is now; the head is not drawn again. */
  function paintState() {
    const s = stateEl;
    if (!s || (!E && !own())) return;
    const now = stateNow(), c = now.c;
    const what = obj.label.toLowerCase(), model = g.entry.model, origin = now.fromUnit ? 'read' : now.kept ? 'kept' : 'loaded';
    const reads = canFetch(obj) ? ` Get from device reads the ${what} from the ${model}.` : '';
    const whole = obj.sendAll ? ` "${obj.sendAll.label}" sends the whole ${what}.` : waiting && obj.slots?.store ? ` Store keeps it in the ${model}.` : '';
    const stays = ' Changes stay in the editor until you send them.'; // (an object whose changes wait for a send)
    // sendAll.memory: the unit keeps what a setting's own message changes (no edit buffer): Compare changes its memory
    const keeps = obj.sendAll?.memory === true && goes() ? ` The ${model} stores what is shown.` : '';
    s.chip.className = `state-chip ${c.kind}${c.kind === 'kept' && c.unsent ? ' unsent' : ''}`;
    if ((c.kind === 'default' && canFetch(obj)) !== unreadShown) { unreadShown = !unreadShown; if (unreadShown) body.setAttribute('data-unread', ''); else body.removeAttribute('data-unread'); }
    s.chip.textContent = c.text;
    s.chip.title = {
      // (the name of an object can be a plural, "Instrument settings": no "it", no verb after the name)
      compare: `The ${what}, as ${origin}.${keeps}`,
      stored: `The ${what}, as stored in ${now.stored}.`,
      default: `Default values are shown.${canFetch(obj) ? ` Get from device reads the ${what} from the ${model}.` : ''}${waiting ? stays : obj.notLive ? '' : ' Changes are sent as you make them.'}`,
      read: `The ${what}, as read from the ${model}.`,
      loaded: `The ${what}, as loaded into the editor.`,
      kept: `The ${what}, as kept on this computer (${keptWhen(now.kept?.at)}). Nothing was sent when the page opened.${whole}${reads}`,
      changed: `The ${what}, as ${origin} and then changed.${waiting ? (tracked ? '' : stays) : obj.notLive ? '' : ' Changes are sent as you make them.'}`,
      unsent: `The ${model} does not have all of this.${whole}`,
    }[c.kind] || '';
    s.undo.disabled = !now.canUndo;
    s.redo.disabled = !now.canRedo;
    s.compare.disabled = !now.comparing && !now.changed;
    s.compare.classList.toggle('on', now.comparing);
    s.compare.setAttribute('aria-pressed', String(now.comparing));
    s.compare.title = now.comparing ? 'Bring your version back' : `Show the ${what} as ${origin}. Press again for your version.${keeps}`;
    if (s.differ) {
      const on = changedOnly();
      s.differ.disabled = !on && !now.changed;
      s.differ.classList.toggle('on', on);
      s.differ.setAttribute('aria-pressed', String(on));
      s.differ.title = on ? 'Show all settings again' : `Show only the cards with a setting that differs from the ${what} as ${origin}.`;
    }
    // (where nothing goes to the unit, the line says that what is shown is not what is heard)
    s.note.textContent = now.comparing ? `Shown: the ${what} as ${origin}${now.heard ? '' : ', in the editor only'}. Compare again brings your version back.`
      : now.kept ? `Kept on this computer: ${keptWhen(now.kept.at)}. Nothing was sent.` : '';
    if (s.discard) {
      s.discard.hidden = !now.kept || now.comparing;
      s.discard.title = `Remove the kept version. ${readsNow() ? `The ${what} is then read from the ${model}.` : 'Default values are then shown.'} Undo brings the kept version back.`;
    }
    markSends(c.kind === 'unsent' || !!c.unsent);
    g.keepSoon?.(); // (what is kept of this device on the computer follows: kept.js)
  }
  // The keys of the page while it is shown, all with a modifier (plain letters play the audition keyboard; U10
  // part 3, decision D5). Cmd in place of Ctrl, and Option in place of Alt, on a Mac.
  //   Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z   undo and redo (a text box keeps its own undo)
  //   Ctrl+Enter                     the whole send;   Ctrl+G   Get from device
  //   Ctrl+S                         Store in the slot (the question of the button is asked)
  //   Alt+Left, Alt+Right            the tab before, the next tab (the list of sections likewise)
  //   Alt+Up, Alt+Down               the slot before, the next slot of the list
  // A key presses its button: a button that is not there or is disabled leaves the key without effect, and what a
  // button asks, the key asks. What is typed in a text box is set first. Ctrl+S and Ctrl+G never reach the browser
  // from an editor page (its "Save page" and "Find"), and Alt+Left / Alt+Right do not on a page with tabs (its Back
  // and Forward). A text box and a list keep their own Alt keys. A dialog over the page takes the keys.
  function stateKey(ev) {
    if (!alive || ev.defaultPrevented) return;
    const mod = !!(ev.ctrlKey || ev.metaKey), alt = !!ev.altKey;
    if (mod === alt) return; // (none, or both: AltGr)
    const k = String(ev.key || '').toLowerCase();
    const t = ev.target;
    const textBox = !!(t?.isContentEditable || /^textarea$/i.test(t?.tagName || '') || (/^input$/i.test(t?.tagName || '') && !/^(range|checkbox|radio|button)$/i.test(t.type || '')));
    const dialog = () => !!document.querySelector?.('wa-dialog[open], dialog[open]');
    if (mod && (k === 'z' || k === 'y')) {
      if ((!E && !own()) || textBox || dialog()) return;
      ev.preventDefault?.();
      if (k === 'z' && !ev.shiftKey) undo(); else redo();
      return;
    }
    if (ev.shiftKey || dialog()) return;
    if (mod && (k === 'enter' || k === 's' || k === 'g')) {
      const btn = () => (k === 'enter' ? sendBtn : k === 's' ? (obj.slots ? sl?.card?.store : null) : getBtn);
      if (k !== 'enter' || btn()) ev.preventDefault?.();
      if (ev.repeat) return;
      if (textBox) t.blur?.();
      const b = btn();
      if (b && !b.disabled && !b.hidden) b.click();
      return;
    }
    // Ctrl+F: the filter of the slot list (a page without a list keeps the browser's own Find)
    if (mod && k === 'f') {
      const box = sl?.card?.filter;
      if (!box || box.hidden || !box.parentNode) return;
      ev.preventDefault?.();
      box.focus?.();
      box.select?.();
      return;
    }
    if (!alt || textBox || /^select$/i.test(t?.tagName || '')) return;
    if ((k === 'arrowleft' || k === 'arrowright') && sections && !panel) {
      const list = sectionsShown() || [];
      const at = list.findIndex((x) => x.key === st.section);
      const to = at < 0 ? null : list[at + (k === 'arrowleft' ? -1 : 1)];
      ev.preventDefault?.();
      if (to) pickSection(to.key);
    } else if ((k === 'arrowup' || k === 'arrowdown') && obj.slots && sl?.card && sl.shown.length) {
      const list = sl.shown, at = list.indexOf(slotSel());
      ev.preventDefault?.();
      const to = k === 'arrowdown' ? at + 1 : at < 0 ? list.length - 1 : at - 1;
      selectSlot(list[Math.max(0, Math.min(list.length - 1, to))]);
    }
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
    const msgs = sysexMessages(new Uint8Array(await files[0].arrayBuffer())).filter((m) => !isDamagedRoland(m)); // .syx or a MIDI file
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
  const slotActs = (i = slotSel()) => {
    const s = obj.slots;
    // slots.cannotRead(bank, i, ctx) -> why | null (opt-in): one slot that cannot go into the editor
    const why = i === null ? null : s.cannotRead?.(st.bank, i, g.ctx) ?? null;
    return {
      play: s.recall || s.play ? gate(s.recallNeeds, { title: 'Select this slot on the unit' }) : null,
      edit: s.fetch && s.readable?.(st.bank, g.ctx) !== false ? (why ? { disabled: true, title: why } : gate(slotNeeds(), { title: s.local ? 'Put this slot into the editor and play it' : 'Read this slot into the editor' })) : null,
      store: s.store && s.writable?.(st.bank, g.ctx) !== false ? gate(s.storeNeeds ?? slotNeeds(), { title: 'Store the editor contents into this slot' }) : null,
    };
  };

  function slotCard() {
    if (sl.card) return sl.card;
    const c = sl.card = {};
    const act = (glyph, cls, run) => h(`button.btn.small${cls}`, { type: 'button', onclick: run }, icon(glyph), h('span'));
    c.title = h('h2');
    c.bank = h('select', { 'aria-label': 'Bank', onchange: () => { st.bank = c.bankKeys.find((v) => String(v) === c.bank.value) ?? c.bankKeys[0]; keepView({ bank: st.bank }); c.wrap.scrollTop = 0; renderSlots(); autoNames(); } });
    c.note = h('div.slot-note');
    c.status = h('div.slot-status');
    c.filter = h('input.slot-filter', {
      type: 'search', placeholder: 'Filter: number or name', 'aria-label': 'Filter the list', title: `Show only the slots whose number or name has these words (${MOD}+F)`,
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
    c.keys = h('div.small.muted.slot-keys.key-hints', { title: `${ALT}+Up, ${ALT}+Down: the slot before, the next slot, from anywhere on the page` });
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
    c.bankKeys = banks.map(([v]) => v); // a bank key is a number or a text: the select has only texts
    if (c.bankSig !== sig) { c.bankSig = sig; clear(c.bank); for (const [v, l] of banks) c.bank.append(h('option', { value: v }, l)); }
    c.bank.value = String(st.bank);
    const names = bankNames(g, obj, st.bank);
    const count = slotCount();
    // the note: drawn again only when its text changes, so an opened "More" stays open
    const note = typeof s.note === 'function' ? s.note(st.bank, g.ctx) : s.note;
    if (c.noteText !== note) { c.noteText = note; clear(c.note); const n = note ? shortNote(note) : null; if (n) c.note.append(n); }
    const to = s.noteLink?.(g.ctx) || null; // what the list waits for, on another page of the device
    c.wait?.remove(); c.wait = to ? h('div.small.muted', `${to.text} `, h('a', { href: `#/d/${g.entry.id}/${to.page}` }, to.label)) : null; if (c.wait) c.note.after(c.wait);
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
    if (canScan(obj, st.bank, g.ctx) && !mine && namesSwitch(obj, st.bank, g.ctx)) c.status.append(h('div.small.muted.names-switch', NAMES_SWITCH));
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
    const a = slotActs(i), l = slotWord(i), n = r.name ? `${l} ${String(r.name).trim()}` : l;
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
    if (!c.store.hidden && !c.store.disabled) { const tip = c.store.getAttribute('title'); c.store.setAttribute('title', tip ? `${tip} (${MOD}+S)` : `${MOD}+S`); }
    syncHeadStore();
    markSends();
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
    const what = `Reading ${obj.slots.slotLabel?.(st.bank, i) ?? i + 1}`;
    const wait = busyBlock(panel ? null : body, what);
    try {
      g.setBusy(1, what);
      const bank = st.bank;
      const d = await askedRead(g, () => obj.slots.fetch(api, bank, i));
      nameSlot(i, d);
      g.setObjectData(obj.key, d, obj.slots.local ? null : { fromUnit: true }); // (slots.local: the data came from this computer)
      editorIsSlot(bank, i); // the row says so, and Store offers it
      if (alive && sl.card) { renderSlotRows(); flashSlot(i); }
    } catch (err) { g.error(err, 'Read slot'); } finally { wait.done(); g.setBusy(0); }
  }

  // Read names: the bank in the background (generic/namesjob.js), as one dump when it has one (the quickest); the page
  // and other pages go on meanwhile
  async function scanNames() {
    const bank = st.bank;
    const note = namesQuestion(obj, bank, g.ctx);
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
    if (g.def?.beforeWrite && !(await beforeWrite(g, obj, asList(obj.slots.store(bank, i, g.ctx, sent))))) return;
    if (g.def?.refusal) g.setBusy(1, `Storing into ${label}`);
    const out = asList(obj.slots.store(bank, i, g.ctx, sent)); // (built once: a build may keep state; put builds anew for a second try)
    const taken = await sendStore(g, out, () => send(out), label).finally(() => { if (g.def?.refusal) g.setBusy(0); });
    if (!taken) return; // the unit said no, and why: nothing is sent again
    if (obj.slots.stored) { // a unit that may lose a store: read back (storecheck.js)
      g.setBusy(1, `Checking ${label}`);
      const kept = await checkStored(g, obj, bank, i, sent, put).finally(() => g.setBusy(0));
      if (!kept) { toast(notStored(g.entry.model, label, kept), 'warn', 8000); return; }
    }
    if (st.bank === bank) nameSlot(i, sent);
    editorIsSlot(bank, i);
    if (E && waiting) noteSent(E, sent); // (changes wait for a send: this was one)
    if (E && sameBytes(sent, data())) { E.stored = { label, data: sent }; E.kept = null; } // (the state line says so until the next change)
    paintState();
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
    if (!alive || !autoNamesOn(s, st.bank, g.ctx) || g.namesJob || !g.connected || g.loadingStandard || g.job || (g.can && !g.can(slotNeeds())) || !canScan(obj, st.bank, g.ctx)) return;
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
  st.changedOnly = !!g.viewState?.[obj.key]?.changedOnly; // ("Changed only": this session of the device)
  st.folded = new Set(Array.isArray(last.folded) ? last.folded : []); // the cards folded to their title (kept per device and object)
  if (obj.slots && last.bank !== undefined) {
    const banks = typeof obj.slots.banks === 'function' ? obj.slots.banks(g.ctx) : obj.slots.banks;
    if (banks?.some(([v]) => v === last.bank)) st.bank = last.bank;
  }
  // the height of the head row, for what stays under it (css/app.css: --obj-head-h); a head of several rows on a low
  // window scrolls with the page
  let headWatch = null;
  if (typeof ResizeObserver === 'function' && root.style?.setProperty) {
    headWatch = new ResizeObserver(() => {
      const w = stick.clientWidth;
      if (w !== headW) { headW = w; fitHead(); } // (the buttons that have room in one line)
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
    slots: () => { renderSlots(); autoNames(); return slotsEl; }, stateChanged: () => paintState() }) || null;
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
    const put = () => { if (alive && !st.found) root.scrollTop = last.scroll; };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(put); else put();
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('keydown', stateKey);
    offs.push(() => document.removeEventListener('keydown', stateKey));
  }
  return { focusParam, actions: pageActions, destroy() {
    // Compare is left with the page: the edited version is in the editor again, and the unit is told
    if (E?.compare) { const x = E.compare.edited; E.compare = null; try { swap(x); } catch { /* the device is closing */ } }
    stopRanges(); zones?.destroy(); holding(false);
    panel?.settle?.(); alive = false; clearTimeout(st.jobTimer); clearTimeout(st.readsTimer); clearTimeout(st.playTimer); for (const off of offs) off?.();
    keepView({ scroll: root.scrollTop || 0, at: st.section }, false);
    g.host?.keyboard?.highlight?.(null); // (a key range a card marked on the audition keyboard)
    headWatch?.disconnect(); packing?.disconnect(); for (const k of ['--obj-head-h', '--obj-top-h', '--view-h']) root.style?.removeProperty?.(k);
  } };
}
