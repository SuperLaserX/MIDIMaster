// Generic MIDI module: opens any MIDI device in the catalog. Standard MIDI messages,
// a SysEx Branch Library, Sample Dump transfers and a SysEx console work for every device;
// a device definition (from firmware analysis) adds its parameters and dump requests.

import { Emitter } from '../../core/emitter.js';
import { h, toast } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';
import { loadSlotNames, saveSlotNames } from './namecache.js';
import { DeviceClient } from '../../core/midi/device-client.js';
import { LoopbackTransport } from '../../core/midi/loopback.js';
import { manufacturerName } from '../../core/midi/describe.js';
import { introView } from './views/intro.js';
import { playView } from './views/play.js';
import { librarianView } from './views/librarian.js';
import { samplesView } from './views/samples.js';
import { consoleView } from './views/console.js';
import { setupHint } from './unit-setup.js';
import { waitAfter } from './pacing.js';
import { portsByModel } from './port-match.js';
import { UX } from '../../core/ux.js';
import { settingsIndex } from './search.js';
import { paramsView } from './views/params.js';
import { editorView } from './views/editor.js';
import { multiView } from './views/multi.js';
import { loadObject, readBankNames, canFetch, objectApi, sendOut } from './objects.js';
import { inputsView } from './views/inputs.js';
import { galleryView } from './views/gallery.js';
import { generatorView } from './views/generator.js';
import { generatorOf } from './generator.js';
import { noteLoad, noteEdit } from './edits.js';
import { restoreKept, keepEdits } from './kept.js';
import { noDumpText } from './fulldump.js';
import { groovePages } from './groove/views.js';
import { resolveFunction, scaleToParam } from '../../core/midi/functions.js';
import { readParam, writeShown, paramRange } from '../../core/model/memmap.js';

/** DIN MIDI's most: 31 250 baud, 10 bits a byte. */
const DIN_BPS = 3125;

export class GenericContext extends Emitter {
  constructor(host, entry, def) {
    super();
    this.host = host;
    this.entry = entry;
    this.def = def;
    this.demo = host.demo;
    if (this.demo) host.useTransport(new LoopbackTransport(entry, def));
    this.transport = host.transport;
    // def.neverCC: controllers that harm the unit (erase, restart). They never leave the app: not from the Controllers page, Thru or a mapping.
    this.neverCC = this.transport.neverCC = new Set(def?.neverCC || []);
    this.online = false;
    this.identityReply = null;
    this.objectData = {}; // object key -> Uint8Array, shared by the editor pages
    this.viewState = {}; // object key -> what its page showed last (section, bank, scroll): views/editor.js
    this.slotNames = {}; // object key -> Map('bank:slot' -> name)
    this.unconfirmed = {}; // object key -> Set('bank:slot'): remembered names not read again yet
    this.namesChanged = []; // remembered names found different when read again
    this.loadNameCache();
    this.job = null; // a background dump (dumpjob.js), shown by the Branch Library page
    this.loading = new Set(); // object keys being read in the background
    this.loadedKeys = new Set(); // object keys read from the device (or a file)
    this.leaveGuards = new Map(); // questions before the device closes (opt-in): see beforeLeave()
    this.client = new DeviceClient(this.transport, this.clientSettings(), { deviceName: entry.model });
    if (def?.parse) this.client.parse = (raw) => def.parse(raw) || DeviceClient.prototype.parse.call(this.client, raw);
    if (def?.refusal) this.client.refusal = (raw) => def.refusal(raw, this.ctx); // the unit's own reason in place of "No reply" (fulldump.js)
    // def.gapAfter(bytes, ctx) -> ms: a pause the device needs after a message before it takes the next one
    // (the EX5 after a large drum kit); every path that sends through the client honours it.
    // (def.skipOnSend(bytes, ctx) -> reason: messages the Branch Library leaves out when it sends a dump back,
    // views/librarian.js.)
    // Counted from the message's end: the time on the cable is added (pacing.js), at the speed this port was measured at.
    if (def?.gapAfter) {
      this.client.ownPause = (bytes) => def.gapAfter(bytes, this.ctx);
      this.client.gapAfterFn = (bytes) => waitAfter(entry.id, Number(def.gapAfter(bytes, this.ctx)) || 0, bytes, this.wireBps());
    }
    // def.answer(raw) -> message | null: a unit that waits for a word from us in the middle of its own message (the
    // Hydrasynth's pieces) gets it at once, past the queue; it is part of the transfer, whoever asked for that.
    this.offs = [
      host.settings.on('change', () => this.client.setSettings(this.clientSettings())),
      this.client.on('busy', (n) => { if (!this.opBusy) host.setBusy(n); }),
      // another port: what the connection carries may change (def.link), so pages redraw
      // another port: its own pace (a speed measured on USB is not DIN's), and what it carries (def.link)
      this.transport.on('connection', () => { this.client.setSettings(this.clientSettings()); this.renderStatus(); if (this.def?.link) this.emit('refresh'); }),
      def?.answer ? this.transport.on('sysex', (raw) => { const a = def.answer(raw, this.ctx); if (a && this.transport.output) this.transport.send(a); }) : null,
    ];
  }

  clientSettings() {
    const m = this.host.settings.value.midi;
    // a measured pace (Connect page, speedtest.js) replaces the global DIN-MIDI defaults for this
    // device, on the port it was measured on (USB and DIN differ); the definition's own minimum
    // (e.g. time to write EEPROM) still applies
    const sp = this.measuredSpeed();
    const gap = sp?.sendGap ?? this.link?.gap ?? m.sysexGap;
    const bps = sp?.sendBps || (sp?.receiveBps ? Math.max(m.bytesPerSecond, sp.receiveBps) : m.bytesPerSecond);
    // replyBps: how fast replies arrive, for the time a long reply may take (timeouts): the measured reply speed, never
    // the send pace (row 78: a send pace of "back to back", 1 000 000 bytes/s, gave a 21 s microX bank over DIN a 4 s
    // timeout); over DIN MIDI (def.link key 'din') no reply comes faster than the wire's 3125 bytes/s
    const replyBps = this.link?.key === 'din' ? Math.min(sp?.receiveBps || m.bytesPerSecond, DIN_BPS) : sp?.receiveBps || m.bytesPerSecond;
    // def.ownTiming (Connect page, MIDI speed): a gap and a timeout the person set for a unit that is not measured
    const own = this.def?.ownTiming ? this.host.device.value.timing || {} : {};
    return { deviceId: this.deviceId, minGap: this.demo ? 10 : own.gap ?? Math.max(this.def?.minGap ?? 0, gap), timeout: own.timeout ?? m.replyTimeout, bytesPerSecond: bps, replyBps };
  }

  /** Bytes a second a message travels at on the open port: a cable's, unless replies were measured coming in faster (USB). */
  wireBps() {
    const back = this.link?.key === 'din' ? 0 : this.measuredSpeed()?.receiveBps || 0;
    return this.demo ? 1e6 : back > 2 * DIN_BPS ? back : DIN_BPS;
  }

  /** The speed measured on the Connect page, when it was measured on the port open now (else null). */
  measuredSpeed() {
    const sp = this.host.device.value.speed;
    if (!sp) return null;
    const out = this.transport?.output?.name;
    return !sp.port || !out || sp.port === out ? sp : null;
  }

  get channel() { return this.host.device.value.channel ?? 0; }
  set channel(ch) { this.host.setChannel(ch); this.renderStatus(); }
  get deviceId() { return this.host.device.value.deviceId ?? this.def?.sysex?.deviceIdDefault ?? 0; }
  set deviceId(id) { this.host.device.update({ deviceId: id }); this.client.setSettings({ deviceId: id }); this.loadNameCache(); for (const o of this.def?.objects || []) this.emit('names', o.key); this.renderStatus(); }
  get connected() { return !!this.transport.output; }
  get ctx() { return { channel: this.channel, deviceId: this.deviceId, entry: this.entry, data: this.objectData, names: this.slotNames, loaded: this.loadedKeys, settings: this.host.device.value, link: this.link }; }

  // ------------------------------------------------------------ what the connection carries
  // def.link({input, output, inputs, outputs}) -> {key, label, can: ['sysex', 'cc', 'nrpn', 'pc', 'notes', ...], note}
  // (inputs / outputs: the names of every port available, e.g. to see that a device's own USB ports are there)
  // from the open ports' names, for a device whose connections differ (the SYSTEM-8: SysEx only on its
  // USB "CTRL" port; DIN MIDI and the plain USB port carry notes, controllers and program changes).
  // gap (in what def.link returns): ms between SysEx messages on this connection, when the firmware shows what it
  // takes (the default is a DIN pace); a speed measured on the Connect page still wins.
  // def.linkNeeds: {[capability]: 'what gives it'} for the messages ('the USB connection (SYSTEM-8 CTRL)').
  // Objects, actions, slots, sendAll and requests declare `needs` (a capability or a list): pages disable
  // what the link cannot do and say which connection is needed. Without def.link everything is allowed.
  get link() {
    if (!this.def?.link || this.demo || !this.connected) return null;
    let all = { inputs: [], outputs: [] };
    try { const p = this.transport.ports?.(); if (p) all = { inputs: p.inputs.map((x) => x.name), outputs: p.outputs.map((x) => x.name) }; } catch { /* no port list */ }
    try { return this.def.link({ input: this.transport.input?.name || '', output: this.transport.output?.name || '', native: !!this.transport.native, ...all }) || null; } catch { return null; }
  }

  /** True when the current connection carries `needs` (a capability or a list; none: true). */
  can(needs) {
    const l = this.link;
    if (!needs || !l?.can) return true;
    return [].concat(needs).every((n) => l.can.includes(n));
  }

  /** Why `needs` is not available over the current connection, or null when it is. */
  cannot(needs) {
    if (this.can(needs)) return null;
    const l = this.link;
    const missing = [].concat(needs).filter((n) => !l.can.includes(n));
    const how = [...new Set(missing.map((n) => this.def.linkNeeds?.[n] || `a connection that carries ${n}`))].join(' and ');
    return `Not available over ${l.label}: this needs ${how}. Select the ports on the Connect page.`;
  }

  /** New data for object `key` (a read, a file, a library sound): its page is drawn again. how (edits.js noteLoad):
   *  {fromUnit: true} read from the unit, {unsent: true} known not to be on the unit, {edit: true, key, sent} a
   *  change of the sound that goes this way (a typed name), not a load, {kept: {at}} the version kept when the
   *  device was left (kept.js). */
  setObjectData(key, data, how = null) {
    const next = Uint8Array.from(data);
    noteLoad(this, key, next, how); // (a whole new sound is an undo step of its page, and its new "as read")
    this.objectData[key] = next;
    this.loadedKeys.add(key);
    this.emit('object', key);
    this.keepSoon?.(); // (kept.js; a test's own context has none)
  }

  /** What is kept of this device's edits on this computer (kept.js) follows the editor: soon, after a change. */
  keepSoon() {
    if (this.destroyed || this.keepTimer) return;
    this.keepTimer = setTimeout(() => { this.keepTimer = null; this.keepNow(); }, 1500);
    this.keepTimer?.unref?.(); // (a test run does not wait for it)
  }
  /** ... and now: the device closes, or the page goes. */
  keepNow() {
    clearTimeout(this.keepTimer);
    this.keepTimer = null;
    try { keepEdits(this); } catch { /* nothing is kept */ }
  }

  /** Slot names remembered from earlier sessions with this device (catalog id + device ID). */
  loadNameCache() {
    if (this.demo) return;
    this.slotNames = loadSlotNames(this.entry.id, this.deviceId);
    this.unconfirmed = {};
    for (const [key, m] of Object.entries(this.slotNames)) this.unconfirmed[key] = new Set(m.keys());
  }

  /** True for a name remembered from an earlier session and not read from the device again yet. */
  nameUnconfirmed(key, bank, slot) { return !!this.unconfirmed[key]?.has(`${bank}:${slot}`); }
  /** True while some remembered names of a bank have not been read again. */
  namesPending(key, bank) { for (const k of this.unconfirmed[key] || []) if (k.startsWith(`${bank}:`)) return true; return false; }

  setSlotName(key, bank, slot, name) {
    const k = `${bank}:${slot}`;
    const m = (this.slotNames[key] ??= new Map());
    const old = m.get(k);
    if (this.unconfirmed[key]?.delete(k) && old !== name) this.namesChanged.push({ key, bank, slot, old, name });
    m.set(k, name);
    clearTimeout(this._namesTimer);
    this._namesTimer = setTimeout(() => {
      this.emit('names', key);
      if (!this.demo) saveSlotNames(this.entry.id, this.deviceId, this.slotNames);
    }, 120);
  }

  /** Tell the user which remembered names were different on the device (after a read). */
  reportNameChanges() {
    const ch = this.namesChanged.splice(0);
    if (!ch.length) return;
    const label = ({ key, bank, slot }) => this.def?.objects?.find((o) => o.key === key)?.slots?.slotLabel?.(bank, slot) ?? `${bank}:${slot}`;
    const list = ch.slice(0, 6).map((c) => `${label(c)} ${c.old || '(empty)'} → ${c.name || '(empty)'}`).join('; ');
    toast(`${ch.length} name${ch.length > 1 ? 's' : ''} changed on the ${this.entry.model} since last time: ${list}${ch.length > 6 ? '; ...' : ''}`, 'info', 8000);
  }

  /** A message in the corner, for the pages that definitions draw themselves (core/ui/dom.js). */
  toast(message, kind, ms) { return toast(message, kind, ms); }

  // a request dropped on purpose (Panic, leaving the device: DeviceClient.cancelWhere) is not an error to show
  /** An error: said by the shell (a message that stays until closed). Pages hear it first ('error', {err, context}):
   *  one that shows it in its own head (the editor's banner, views/editor.js) sets `banner`, and the corner message
   *  then goes by itself; `quiet` when the page shows that same failure already (no second message). */
  error(err, context, opts = {}) {
    if (cutOffQuiet(err, context, this.destroyed)) return;
    const shown = { err, context, banner: false, quiet: false };
    this.emit('error', shown);
    if (shown.quiet) { console.error(err); return; }
    this.host.error(err, context, shown.banner ? { ...opts, sticky: false } : opts);
  }

  // ------------------------------------------------------------ asking before the device closes (opt-in)
  // A page that leaves something on the unit to settle (the Generator's result in a user program: views/generator.js,
  // generator.playInto) registers a guard: g.leaveGuards.set(key, {asks() -> bool, ask() -> Promise<bool>}). The shell
  // asks through the module instance (leaveAsks(), beforeLeave(): shell/app.js route()) before another device or the
  // home page closes this one, while the device can still be written to; ask() resolves false to stay. A page change
  // inside the device closes no device: the page asks itself as it goes (its view's destroy()).
  /** True when a guard has something to ask before the device closes. */
  leaveAsks() {
    for (const x of this.leaveGuards.values()) { try { if (x.asks()) return true; } catch { /* a guard that cannot tell */ } }
    return false;
  }

  /** Ask every guard that has something to settle, in turn: false (stay) as soon as one says so. */
  async beforeLeave() {
    for (const x of [...this.leaveGuards.values()]) {
      let asks = false;
      try { asks = x.asks(); } catch { asks = false; }
      if (asks && !(await x.ask())) return false;
    }
    return true;
  }

  // ------------------------------------------------------------ MIDI inputs (core/midi/inputs.js)
  /** Objects a controller can change: the page last shown first, then sounds, then the rest. */
  mappableObjects() {
    const objs = (this.def?.objects || []).filter((o) => o.params?.length && o.init);
    const rank = (o) => (o.key === this.activeObject ? 0 : o.toCommon ? 1 : 2);
    return objs.slice().sort((a, b) => rank(a) - rank(b));
  }

  /** {obj, p} that a function id means on this device (the first object that has it), or null. */
  resolveMapped(fn) {
    const ctx = this.ctx;
    // sounds (objects with a translator) and the page shown last; not settings objects (a drum kit's
    // "Decay" is not the amp envelope)
    for (const obj of this.mappableObjects().filter((o) => o.toCommon || o.key === this.activeObject)) {
      const data = this.objectData[obj.key] || obj.init();
      const sections = new Map((obj.sections || []).map((s) => [s.key, s.label]));
      const p = resolveFunction(fn, obj.params, {
        groupOf: (x) => `${x.group || ''} ${sections.get(x.section) || ''}`,
        usable: (x) => { try { const v = x.dynamic ? x.dynamic(data, ctx) : null; return !v?.hidden && !v?.readOnly; } catch { return true; } },
      });
      if (p) return { obj, p };
    }
    return null;
  }

  /** Set parameter p of object obj as its editor page does: written into the editor's data, sent as the
   *  parameter's own message, and its `after` hook run. False when the value did not change. */
  setParam(obj, p, value) {
    const ctx = this.ctx;
    const d = (this.objectData[obj.key] ??= obj.init());
    if (!writeShown(d, p, value, ctx)) return false;
    const v = readParam(d, p);
    const out = p.send ? p.send(v, ctx, d) : obj.sendParam?.(p, v, d, ctx);
    if (out && this.connected) sendOut(this, out, `${obj.key}:${p.sendKey || p.key}`);
    noteEdit(this, obj.key, p.key, (!!out && this.connected) || !!obj.liveLink?.(this)); // (an undo step of the object's page: edits.js)
    this.keepSoon?.();
    const said = p.after?.(d, v, ctx);
    if (said) toast(said, 'info');
    return true;
  }

  /** {obj, p} a mapping target ({type: 'param', object, param} | {type: 'function', fn}) means here, or null. */
  mappedTarget(t) {
    if (t?.type === 'param') {
      const obj = (this.def?.objects || []).find((o) => o.key === t.object);
      const p = obj?.params?.find((x) => x.key === t.param);
      return obj && p ? { obj, p } : null;
    }
    return t?.type === 'function' ? this.resolveMapped(t.fn) : null;
  }

  /** Apply a mapped controller (target {type: 'function', fn} | {type: 'param', object, param}) with
   *  value 0-127: written into the editor's data and sent as the parameter's own message. */
  applyMapped(t, value7) {
    const { obj, p } = this.mappedTarget(t) || {};
    if (!obj || !p) return null;
    const ctx = this.ctx;
    const d = (this.objectData[obj.key] ??= obj.init());
    const view = p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p;
    if (view.hidden || view.readOnly) return null;
    if (this.setParam(obj, p, scaleToParam(view, value7, paramRange(view)))) {
      // the editor page redraws a few times a second, not on every controller message
      if (!this._mappedTimer) this._mappedTimer = setTimeout(() => { this._mappedTimer = null; this.emit('object', obj.key); }, 80);
    }
    return { obj, p };
  }

  /**
   * Panic: drop what waits in the request queue and stop running reads (the connect-time reads, bank names:
   * objects.js readBankNames checks stoppedSince). A background job (a complete dump, a transfer) goes on: only
   * live edits are dropped from the queue while it runs.
   */
  stopOperations(reason = 'Stopped (panic)') {
    this.stopAt = performance.now();
    if (this.job) this.client.cancelWhere((q) => !!q.opts.key, reason);
    else this.client.cancelAll(reason);
    this.emit('stopped');
  }

  /** True when stopOperations ran after `t0` (a performance.now() time). */
  stoppedSince(t0) { return (this.stopAt ?? -Infinity) >= t0; }

  /**
   * Busy indicator for a multi-step operation; the request queue does not clear it meanwhile.
   * background: the line of a read that runs by itself (slot names: namesjob.js; the reads made at connect). It shows
   * while nothing else is in work, and its end does not take away the line of what the person asked for (a read that
   * waits behind it).
   */
  setBusy(n, text, background = false) {
    if (this.standardRead && !this.askedReads) background = true; // the progress that an object's own fetch reports in loadStandard
    const mine = n ? text || true : null;
    // the end of a page's own read can come during loadStandard, when it counts as a background one: no read that the
    // person asked for is open then, so its line goes too (it stayed for ever on a page opened by its address)
    if (!n && background && this.standardRead && !this.askedReads) this.fgBusy = null;
    if (background) this.bgBusy = mine; else this.fgBusy = mine;
    const line = this.fgBusy || this.bgBusy; // what the person asked for comes first
    if (line && line !== mine) { n = 1; text = line === true ? undefined : line; } // the other line is still in work
    else if (!line) n = 0;
    // a background job (dumpjob.js: a complete dump) keeps its line while it runs
    if (!n && this.job) { n = 1; text = this.job.busy?.() || this.job.title; }
    this.opBusy = n ? text || true : null;
    this.host.setBusy(n, text);
  }
  nav(page, params) { this.host.nav(page, params); }

  async connect(names) {
    // def.ports: {input, output} regexes of the ports to use when none are remembered (a device with
    // several USB ports, e.g. the SYSTEM-8 answers SysEx only on "SYSTEM-8 CTRL")
    await this.host.connectPorts({ ...(names || {}), prefer: this.def?.ports || null, ...(this.def?.sendOnly ? { outputOnly: true } : {}) });
    this.renderStatus();
    if (this.connected) this.identify().catch(() => {}).then(() => this.loadStandard());
    return this.connected;
  }

  /**
   * Ask the unit which engines it holds (def.engines.find, js/devices/engines.js): reads, once for the ports that are
   * open; `again` asks anew (an install, the person's wish). Returns true when the unit runs another engine than this one.
   */
  async askEngines(again = false) {
    const E = this.def?.engines, kept = this.host.engines;
    if (!E?.find || !kept || this.demo || !this.connected || !this.can(E.needs)) return false;
    if (again || E.live || kept.found === undefined) {
      this.setBusy(1, 'Asking which engines the unit has', true);
      let found = null;
      try { found = await E.find(this); } catch { found = null; } finally { this.setBusy(0, undefined, true); }
      if (this.destroyed) return false;
      kept.set(found || null);
      this.emit('engines');
    }
    const running = kept.found?.running;
    return running !== undefined && running !== kept.key;
  }

  /**
   * Read what a definition marks as standard information when the device connects:
   * objects with autoLoad (settings, edit buffers), then the definition's connectTasks
   * (e.g. finding installed expansion boards), then slot banks listed in
   * slots.autoNames (memory names). Runs in the background; editor pages update as
   * results arrive.
   *
   * connectTasks: [{label, enabled?(ctx) -> bool, run(api)}]; api is objectApi() of the
   * first object, with `quiet: true` so tasks skip their confirmations.
   */
  async loadStandard() {
    const objs = this.def?.objects || [];
    if (this.loadingStandard || !this.connected || !objs.length) return;
    this.loadingStandard = true;
    const t0 = performance.now();
    const stop = () => this.destroyed || !this.connected || !!this.job || this.stoppedSince(t0);
    const failed = []; // (failed.refused, only when the unit refused something: {object label: its reason})
    const refused = {};
    try {
      if (await this.askEngines()) return; // the unit runs another engine: it would answer none of these reads
      if (stop()) return;
      for (const obj of objs.filter((o) => o.autoLoad && canFetch(o) && this.can(o.needs))) {
        if (stop()) return;
        if (this.loadedKeys.has(obj.key) || this.loading.has(obj.key)) continue; // an open page read it
        this.loading.add(obj.key);
        this.setBusy(1, `Reading ${obj.label}`, true);
        this.standardRead = true;
        try { await loadObject(this, obj); } catch (err) { failed.push(obj.label); if (err?.refused) { refused[obj.label] = err.refused; failed.refused = refused; } } finally { this.standardRead = false; this.loading.delete(obj.key); }
      }
      for (const task of this.def.connectTasks || []) {
        if (stop()) return;
        if ((task.enabled && !task.enabled(this.ctx)) || !this.can(task.needs)) continue;
        this.setBusy(1, task.label, true);
        try {
          await task.run(objectApi(this, objs[0], { quiet: true, refresh: () => this.emit('refresh') }));
        } catch (err) { failed.push(`${task.label} (${err.message})`); }
      }
      for (const obj of objs.filter((o) => this.can(o.slots?.needs ?? o.needs))) {
        for (const bank of obj.slots?.autoNames || []) {
          if (stop()) return;
          const banks = typeof obj.slots.banks === 'function' ? obj.slots.banks(this.ctx) : obj.slots.banks;
          const label = banks.find(([v]) => v === bank)?.[1] ?? '';
          try {
            await readBankNames(this, obj, bank, {
              shouldStop: stop,
              onProgress: (n, total) => this.setBusy(1, `Reading ${obj.slots.label || obj.label} ${label} names ${n}/${total}`, true),
            });
          } catch { failed.push(`${obj.slots.label || obj.label} names`); }
        }
      }
      if (this.destroyed) return; // (the device was closed: no answer is missing)
      this.reportNameChanges();
      this.emit('standard-loaded', failed);
      const no = failed.filter((l) => refused[l]), silent = failed.filter((l) => !refused[l]);
      const said = no.length ? `The ${this.entry.model} refused: ${no.map((l) => `${l} (${refused[l]})`).join(', ')}.` : '';
      if (failed.length) this.host.error(new Error([said, silent.length ? `No reply for: ${silent.join(', ')}. Check the MIDI connection and the device ID.${setupHint(this.def)}` : ''].filter(Boolean).join(' ')), 'Reading device information');
    } finally {
      this.loadingStandard = false;
      this.setBusy(0, undefined, true);
    }
  }

  /** Universal identity request; many devices from the mid-1990s on answer it. */
  async identify() {
    if (this.def?.identity === false) return null; // it answers none: nothing is sent, nothing is waited for
    // (identity.ownId: the unit answers requests to its own device ID only)
    try {
      const raw = await this.client.identity(this.def?.identity?.ownId ? this.deviceId : 0x7f, 1200);
      this.identityReply = raw;
      this.online = true;
    } catch { this.identityReply = null; }
    this.renderStatus();
    this.emit('identity', this.identityReply);
    return this.identityReply;
  }

  renderStatus() {
    const items = [];
    if (this.connected) items.push(h('span.badge', `Ch ${this.channel + 1}`));
    if (this.def?.sysex && this.def.deviceId !== false) items.push(h('span.badge', `ID ${this.deviceId}`));
    const link = this.link;
    if (link) items.push(h('span.badge', { title: link.note || `Connected over ${link.label}: ${link.can.join(', ')}` }, link.short || link.label));
    // def.status(g) -> [{label, value, title?, warn?} | {icon, title, run(g)}]: the device's own gauges (e.g. its free
    // sample memory, as the K2000 module shows its RAM) and a button to read them again; the definition calls
    // g.renderStatus() when they change
    let gauges = [];
    try { gauges = this.def?.status?.(this) || []; } catch { gauges = []; }
    for (const x of gauges) {
      items.push(x.run ? h('button.icon-btn', { title: x.title || '', 'aria-label': x.title || null, onclick: () => x.run(this) }, icon(x.icon || '↻'))
        : h('span.gauge' + (x.warn ? '.c-warn' : ''), { title: x.title || '' }, `${x.label} `, h('b', x.value)));
    }
    this.host.setStatus(h('div.mem', items));
    this.host.setOnline(this.online || (this.connected && !!this.transport.input));
  }

  async start() {
    const shell = this.host.shell;
    if (this.demo) { await this.connect(); return; }
    const go = async () => {
      let d = this.host.device.value;
      // ports the definition names (def.ports) come before the previous device's
      const named = !d.input && !d.output && this.def?.ports && shell.real.ports().outputs.some((p) => this.def.ports.output?.test(p.name));
      // so does a port pair that carries the model's name, when there is exactly one (port-match.js; core/ux.js
      // portByModelName): a unit on USB that was never connected before. It gets the reads of any connection.
      if (!d.input && !d.output && !named && UX.portByModelName) {
        const pair = await portsByModel(this.entry, shell.real.ports()).catch(() => null);
        d = this.host.device.value;
        if (this.destroyed || d.input || d.output) return; // closed, or ports selected by hand meanwhile
        if (pair) { this.connect(pair).catch(() => {}); return; }
      }
      // No ports remembered for this device but some are open (the previous device's, e.g. another
      // engine of the same instrument): use them, and read the device as usual. When they belong to
      // another instrument, the reads fail and say so ("No reply for ...").
      const open = this.transport.output?.name;
      if (!d.input && !d.output && open && !named) this.host.rememberPorts({ input: this.transport.input?.name || '', output: open });
      if (d.input || d.output || open || named) this.connect().catch(() => {});
    };
    // MIDI may start later: by itself, or by Enable MIDI on the Connect page (the shell's 'midi-ready' follows both)
    if (shell.real.access) await go();
    else { const off = shell.on('midi-ready', () => { off(); go().catch(() => {}); }); this.offs.push(off); }
  }

  destroy() {
    this.keepNow(); // (the sounds that were changed and not stored: kept.js)
    this.destroyed = true;
    this.emit('destroyed');
    for (const off of this.offs) off?.();
    if (this.transport.neverCC === this.neverCC) this.transport.neverCC = null;
    this.client.dispose();
  }
}

/**
 * True for a failure nobody needs to be told: what was cancelled, and a read that ended because its device was closed
 * (also where the definition made a text of its own of it: "The unit did not answer"). A write that waited for the
 * unit's answer then is told: the person should look at the unit.
 */
export function cutOffQuiet(err, context, closed) {
  if (/^(read|get|load|open|look|find|check|identi|scan|names)/i.test(String(context || '')) && (closed || err?.cancelled)) return true;
  return !!err?.cancelled && !err.cutOff;
}

/**
 * A page a definition adds itself: its name is the title, until the page has a heading of its own (css .page-title; many
 * pages load their view later). quietTitle: the page needs the room, so the title is for screen readers only.
 */
const titled = (p) => ({ ...p, view(root, g, params) {
  const box = h('div', { 'data-own': '' });
  root.append(h(`h1.page-title${p.quietTitle ? '.quiet' : ''}`, p.label), box);
  return p.view(box, g, params);
} });

// def.variant(settings) -> definition | null (opt-in): another definition of the same device by its settings on this
// computer (host.device.value), e.g. the H3500's "Tiliqua mode"; a switch of def.connectOptions with `reopen` changes it.
// It may be a promise. def.engines: the engines the unit holds (js/devices/engines.js).
// def.sendOnly: true: the unit sends no MIDI back. The input port, Find, the tests, the speed card, Complete dump and the
// recording of dumps are not shown; the definition leaves out what reads (fetch, receive, scanBank, panelDump ...).
// def.opened(g) (opt-in): called once when the device is open and what was kept is back.
export function createGenericModule(entry, base = null) {
  return {
    id: entry.id,
    title: entry.title,
    async create(host) {
      const def = (await base?.variant?.(host.device.value)) ?? base;
      const g = new GenericContext(host, entry, def);
      // the generic Sample Dump page: samplers and def.sds; def.sds === false when the editor has its own
      const sampler = (entry.type === 'smp' || def?.sds) && def?.sds !== false;
      // each object's page, then its gallery pages (obj.galleries, views/gallery.js; one with `after`
      // is a tab of the object's page instead)
      const objectPages = (def?.objects || []).flatMap((obj) => [{
        key: obj.key, label: obj.page || obj.label, icon: obj.icon || '◆', group: obj.navGroup, stored: !!obj.slots?.store,
        view: (root, ctx, params) => editorView(root, ctx, params, obj),
      }, ...(obj.galleries || []).filter((gal) => gal.after === undefined || !obj.sections).map((gal) => ({
        key: `${obj.key}-${gal.key}`, label: gal.page, icon: gal.icon || '▦',
        view: (root, ctx, params) => galleryView(root, ctx, params, obj, gal),
      }))]);
      // Multitimbral objects also get a MIDI channels page (parts, patches and channels); multi.page false: none (the
      // parts only drive the groove Mixer, e.g. a drum machine's instruments on one channel)
      // (multi.tab: the parts are a tab of the object's own page instead, views/multi.js)
      const multiPages = (def?.objects || []).filter((obj) => obj.multi && obj.multi.page !== false && !obj.multi.tab).map((obj) => ({
        key: `${obj.key}-channels`, label: obj.multi.page || 'MIDI channels', icon: '⇶',
        view: (root, ctx, params) => multiView(root, ctx, params, obj),
      }));
      // Pages a definition adds itself: def.pages = [{key, label, icon, view(root, g, params), first}];
      // first: true puts the page before the objects' pages (the sound's own page, drawn by the definition).
      const defPages = (def?.pages || []).map((p) => ({ ...p, icon: p.icon || '◇' }));
      // def.wavetables (opt-in, core/wavetable/hook.js): the shared wavetable tools' page, loaded when it opens
      if (def?.wavetables) {
        defPages.push({
          key: def.wavetables.key || 'wavetables', label: def.wavetables.page || 'Wavetables', icon: '∿',
          view(root, ctx, params) {
            let page = null, gone = false;
            import('./views/wavetable-page.js').then((m) => { if (!gone) page = m.wavetablePage(root, ctx, params, def); }).catch((err) => ctx.error(err, 'Opening the wavetable tools'));
            return { destroy() { gone = true; page?.destroy?.(); } };
          },
        });
      }
      // Objects that opt in to the sound generator (obj.generator, generator.js) get a Generator page.
      const genObjs = (def?.objects || []).filter((obj) => obj.generator && obj.params?.length && obj.init);
      const generatorPages = genObjs.map((obj) => ({
        key: `${obj.key}-generator`, label: generatorOf(obj).page || (genObjs.length > 1 ? `${obj.page || obj.label} Generator` : 'Generator'), icon: 'wand-magic-sparkles',
        view: (root, ctx, params) => generatorView(root, ctx, params, obj),
      }));
      // A groovebox (def.groove, groove/views.js) gets its groove pages (Pattern, Song, Pads, Mixer...) first.
      const groove = groovePages(def);
      const pages = [
        { key: 'intro', label: 'Connect', icon: '◉', view: introView },
        ...groove,
        ...defPages.filter((p) => p.first).map(titled),
        ...objectPages,
        ...multiPages,
        ...defPages.filter((p) => !p.first).map(titled),
        ...generatorPages,
        def?.params?.length ? { key: 'params', label: def.paramsPage || 'Parameters', icon: '◇', view: paramsView } : null,
        def?.controllers === false ? null : { key: 'play', label: 'Controllers', icon: '♪', view: playView, group: 'tools' }, // false: ordinary controllers are sound settings there
        { key: 'inputs', label: 'Input mappings', icon: '⇆', view: inputsView },
        { key: 'librarian', label: 'Branch Library', icon: '☰', view: librarianView },
        sampler ? { key: 'samples', label: 'Samples (SDS)', icon: '∿', view: samplesView } : null,
        { key: 'console', label: 'SysEx Console', icon: '⌨', view: consoleView },
      ].filter(Boolean);
      // a page of the application whose key an object or page of the definition has too (an object 'play', the Controllers
      // page 'play') gets a key of its own: both pages open
      const used = new Set();
      for (const [i, p] of pages.entries()) { if (used.has(p.key)) pages[i] = { ...p, key: `${p.key}-page` }; used.add(pages[i].key); }
      // def.restore(g) (opt-in): state the definition kept from an earlier session (the MC-303's sequencer memory, kept
      // as a Branch Library entry), put back as the device opens; editor pages wait for it before reading on open
      // The sounds that were changed and not stored when the device was left (kept.js) come back after that: nothing is
      // read over them and nothing is sent. They are written again when the page goes (a closed window).
      const kept = () => { try { restoreKept(g); } catch (err) { g.error(err, 'Opening what was kept from last time'); } };
      if (def?.restore && !g.demo) {
        g.restoring = Promise.resolve().then(() => def.restore(g)).catch((err) => g.error(err, 'Opening what was kept from last time'))
          .finally(() => { kept(); g.restoring = null; g.emit('restored'); });
      } else kept();
      def?.opened?.(g);
      if (typeof window !== 'undefined' && window.addEventListener) {
        const flush = () => g.keepNow();
        window.addEventListener('pagehide', flush);
        g.offs.push(() => window.removeEventListener('pagehide', flush));
      }
      g.pages = pages.map(({ key, label }) => ({ key, label })); // for pages that lead to another (Connect: "Open ...")
      g.start().catch(() => {});
      return {
        client: g.client,
        context: g,
        pages: pages.map(({ key, label, icon, group, stored }) => ({ key, label, icon, group, stored })), // group, stored: js/shell/navgroups.js
        render(key, root, params) { return pages.find((p) => p.key === key).view(root, g, params); },
        // the search (Ctrl+K, js/shell/search.js): every setting that applies now, with its page, tab and card
        search: () => [{ label: 'MIDI channel', where: 'Connect', page: 'intro', key: 'channel', parts: { page: 'Connect' }, also: 'receive global basic' },
          ...settingsIndex(def, { pages, ctx: g.ctx, data: (obj) => g.objectData[obj.key] || obj.init?.() })],
        dumps: !noDumpText(def, entry.model), // (the Branch Library page has "Complete dump")
        // def.docks: [{key, label, icon, mount(box, g)}]: panels beside every page (a unit's front panel; js/shell/app.js mountDocks);
        // def.oldPages: {former page key: key}, for bookmarks and the page shown last
        docks: (def?.docks || []).map((d) => ({ ...d, mount: (box) => d.mount(box, g) })),
        oldPages: def?.oldPages,
        // the device's own question before it closes (g.leaveGuards: e.g. the Generator's result in a user program)
        leaveAsks: () => g.leaveAsks(),
        beforeLeave: () => g.beforeLeave(),
        decode: def?.describe || null,
        keyboard: def?.keyboard, // false: the unit plays no MIDI notes, so no audition keyboard
        destroy() { g.destroy(); },
      };
    },
  };
}
