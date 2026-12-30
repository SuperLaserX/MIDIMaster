// MIDIMaster shell: device picker, global settings, MIDI monitor, and the host that
// device modules run in. Each module gets a `host` object (see makeHost) and returns
// pages, optional docks, a status area and a SysEx decoder.

import { MidiTransport } from '../core/midi/transport.js';
import { listenRescan } from '../core/midi/rescan.js';
import { MidiInputs, slotsOf, effectiveMapping, outChannel, InputPacer, newMappingId } from '../core/midi/inputs.js';
import { Settings, rememberDevice, recentDevices, clearRecent, connectedDevices, saveConnected, resumePage, continueTarget, pinnedDevices, storedDevice } from '../core/settings.js';
import { UX } from '../core/ux.js';
import { applyTheme } from '../core/theme.js';
import { h, clear, toast, toastRule, confirmDialog } from '../core/ui/dom.js';
import { mountKeyboard } from '../core/ui/keyboard.js';
import { controlReadout } from '../core/ui/readout.js';
import { longLists } from '../core/ui/longlist.js';
import { icon as iconEl } from '../core/ui/icons.js';
import { Emitter } from '../core/emitter.js';
import { library, openDb } from '../core/library.js';
import { MainLibrary, KvStore } from '../core/mainlib/store.js';
import { getDevice, loadModule, loadDef } from '../devices/registry.js';
import { hostOf, listedIds, enginesOf, engineOf, engineChoices, runningNote } from '../devices/engines.js';
import { homeView, keepStartCards } from './home.js';
import { monitorView } from './monitor.js';
import { mountMessages } from './messages.js';
import { openSearch } from './search.js';
import { navGroups } from './navgroups.js';
import { paletteOpen } from '../core/ui/palette.js';

/** The pages of KEdit2000, the program this editor began as: its bookmarks still open them (the definition's oldPages). */
const KEDIT_PAGES = new Set(['connect', 'program', 'library', 'samples', 'keymaps', 'import', 'discover', 'remote']);

/** A page whose files load when it is asked for, or after the start: its view function, or a promise of it. */
function later(load) {
  let view = null, coming = null;
  return () => view || (coming ??= load().then((v) => (view = v), (err) => { coming = null; throw err; }));
}
// the Head Library brings a quarter of the application's files, so the front page does not wait for it
const SHELL_PAGES = {
  home: () => homeView,
  monitor: () => monitorView,
  settings: later(() => import('./settings-view.js').then((m) => m.settingsView)),
  library: later(() => import('./mainlibrary.js').then((m) => m.mainLibraryView)),
};

export class Shell extends Emitter {
  constructor() {
    super();
    this.settings = new Settings();
    this.ux = UX; // the user's decisions on how the app behaves (core/ux.js)
    this.demo = new URLSearchParams(location.search).has('demo');
    this.real = new MidiTransport();
    this.transport = this.real;
    this.device = null; // {entry, module, instance, host, page, docks}
    this.view = null;
    this.page = null; // 'home' | 'settings' | 'monitor' | device page key
    this.exclusive = false;
    this.online = false;
    this._mainlib = null;
    this.inputs = new MidiInputs(this.settings, (slot, data) => this.routeInput(slot, data));
    this.inputProgram = new Map(); // device id -> program number the inputs' next/previous actions are at
    this.actionState = new Map(); // mapping id -> last value (buttons act on press)
    // controller moves are paced to the open device (core/midi/inputs.js InputPacer): mapped parameters at its
    // client's pace (minGap: the measured speed) while its queue is empty; controllers at the link's byte rate.
    // Each target keeps only its newest value.
    const client = () => this.device?.instance?.client || this.device?.instance?.context?.client || null;
    this.paceParams = new InputPacer({ gap: () => client()?.s?.minGap ?? 0, busy: () => (client()?.pending || 0) > 0 });
    this.paceCC = new InputPacer({ gap: () => 3000 / (client()?.s?.bytesPerSecond || this.settings.value.midi?.bytesPerSecond || 3125) });
  }

  // ------------------------------------------------------------ MIDI inputs (controllers)
  /**
   * A message from controller input `slot`: a mapped controller (paced, newest value per target), or thru to
   * the open device on the slot's channel (core/midi/inputs.js outChannel). Notes, pitch bend, pressure and
   * program changes go out at once; controllers waiting to go out are sent before them, so the order holds.
   */
  routeInput(slot, data) {
    const s = slotsOf(this.settings.value.inputs)[slot];
    const dev = this.device;
    const st = data[0] & 0xf0;
    const ch = data[0] & 15;
    if (st === 0xb0) {
      const m = effectiveMapping(dev?.host.device.value.inputMappings, this.settings.value.inputs?.mappings, slot, ch, data[1]);
      if (m && this.applyMapping(m, data[2])) return;
    }
    if (!s.thru || !dev || !this.transport.output) return;
    const b = Uint8Array.from(data);
    if (st >= 0x80 && st < 0xf0) b[0] = st | outChannel(s, ch, dev.host.device.value.channel ?? 0);
    const out = () => { try { this.transport.send(b); } catch { /* no output */ } };
    if (st === 0xb0) { this.paceCC.push(`cc:${b[0] & 15}:${b[1]}`, out); return; }
    this.paceCC.flush();
    out();
  }

  /** Carry out mapping m with controller value v; false when nothing on the open device takes it. */
  applyMapping(m, v) {
    const t = m.target || {};
    const dev = this.device;
    const ch = (dev?.host.device.value.channel ?? 0) & 15;
    const send = (b) => { try { this.transport.send(b); } catch { /* no output */ } };
    switch (t.type) {
      case 'none': return true;
      case 'cc': if (dev && this.transport.output) this.paceCC.push(`cc:${ch}:${t.cc & 127}`, () => send([0xb0 | ch, t.cc & 127, v & 127])); return true;
      case 'action': {
        // buttons send 127 when pressed and 0 when released: act once per press
        const was = this.actionState.get(m.id) ?? 0;
        this.actionState.set(m.id, v);
        if (!(v >= 64 && was < 64)) return true;
        if (t.action === 'panic') { this.panic(); return true; }
        if (!dev || !this.transport.output) return true;
        const id = dev.entry.id;
        const p = ((this.inputProgram.get(id) ?? 0) + (t.action === 'program-next' ? 1 : -1) + 128) % 128;
        this.inputProgram.set(id, p);
        send([0xc0 | ch, p]);
        toast(`Program ${p + 1}`, 'info', 1200);
        return true;
      }
      case 'function': case 'param': {
        const ctx = dev?.instance.context;
        // a target this device has: its newest value goes out at the device's pace
        if (ctx?.mappedTarget) {
          const r = ctx.mappedTarget(t);
          if (!r) return false;
          this.paceParams.push(`p:${r.obj.key}:${r.p.key}`, () => ctx.applyMapped(t, v));
          return true;
        }
        return !!ctx?.applyMapped?.(t, v);
      }
      default: return false;
    }
  }

  /** The Head Library (one per app; opened on first use). */
  mainLibrary() {
    // Without IndexedDB (some private windows) the cache lives in memory; the folder still works.
    this._mainlib ??= openDb().catch(() => null).then((db) => new MainLibrary(new KvStore(db), {
      pickFolder: (mode) => (window.showDirectoryPicker ? window.showDirectoryPicker({ mode, id: 'midimaster-library' }).catch(() => null) : Promise.reject(new Error('This browser cannot open folders. Use Chrome or Edge.'))),
    }).load());
    return this._mainlib;
  }

  // ------------------------------------------------------------ startup
  start() {
    applyTheme(this.settings.value);
    this.el = {
      nav: document.getElementById('nav'),
      view: document.getElementById('view'),
      conn: document.getElementById('conn-status'),
      crumb: document.getElementById('crumb'),
      status: document.getElementById('module-status'),
      busy: document.getElementById('busy'),
      busyText: document.getElementById('busy-text'),
      docks: document.getElementById('dock'),
      dockButtons: document.getElementById('dock-buttons'),
      keyboard: document.getElementById('keyboard-dock'),
      app: document.getElementById('app'),
      navToggle: document.getElementById('btn-nav'),
      navScrim: document.getElementById('nav-scrim'),
    };
    this.keyboard = mountKeyboard(this.el.keyboard, this.keyboardApp(), this.settings.value.keyboard);
    controlReadout(this.el.view); // the control under the pointer, named whole in one line at the lower edge of the page
    longLists(UX.listSearch); // long lists open with a search line
    this.applyKeyboardVisibility();
    this.settings.on('change', (v, patch) => { applyTheme(v); this.applyKeyboardVisibility(); if (patch?.inputs) this.inputs.reopen(); this.emit('settings', v); });
    this.watchMidi();
    this.startChrome();
    document.getElementById('btn-panic').addEventListener('click', () => this.panic());
    document.getElementById('btn-settings').addEventListener('click', () => this.go('#/settings'));
    // the busy line of a running dump leads to the Branch Library page, which shows it
    this.el.busy.addEventListener('click', () => { if (this.deviceJob() && this.device.page !== 'librarian') this.go(`#/d/${encodeURIComponent(this.device.entry.id)}/librarian`); });
    document.getElementById('brand').addEventListener('click', () => this.go('#/'));
    this.real.on('connection', () => this.renderTop());
    // a port that fails is tried again until it opens, and an input and output fail together: say it once
    const told = new Set();
    const portFailed = (name, err) => {
      const pair = [this.real.input?.name, this.real.output?.name];
      if (told.has(name) || (this.real.native && pair.includes(name) && pair.some((n) => told.has(n)))) return;
      told.add(name);
      toast(err?.code === 'missing' ? `"${name}" is not connected.`
        : this.real.native ? `"${name}" is switched off, or in use by another program (MIDI-OX, a DAW, a browser tab using MIDI). MIDIMaster connects again by itself.`
          : `"${name}" is in use by another program (MIDI-OX, a DAW, another MIDIMaster tab or window?). Close it there, then select the port again.`, 'bad', 10000);
    };
    this.real.on('connection', () => told.clear());
    this.real.on('link', (now, before) => {
      this.renderTop();
      if (now !== 'ok') return;
      told.clear();
      if (before !== 'ok') toast(`Reconnected: ${this.real.output?.name || this.real.input?.name}.`, 'good');
    });
    this.real.rescanBlock = () => (this.deviceJob() ? 'a dump or recording is running' : null);
    this.real.on('port-busy', portFailed);
    this.inputs.on('port-busy', portFailed);
    let sendFailedAt = -Infinity; // a dump to a port that is gone fails for every message: say it once
    this.real.on('send-error', (name, err) => {
      if (performance.now() - sendFailedAt < 10000) return;
      sendFailedAt = performance.now();
      if (err?.code === 'busy' || err?.code === 'missing') portFailed(name, err); else toast(`Sending to "${name}" failed: ${err?.message || err}. Is it still connected?`, 'bad', 8000);
    });
    window.addEventListener('hashchange', () => this.route());
    // a background job (a complete dump) of the open device: closing the tab stops it
    // a background job (a complete dump) of the open device, or something its pages left to settle (the Generator's
    // result in a user program: generic/module.js leaveAsks): closing the tab asks
    window.addEventListener('beforeunload', (ev) => { if (this.deviceJob() || this.device?.instance?.leaveAsks?.()) { ev.preventDefault(); ev.returnValue = ''; } });
    // Rescan ports (core/midi/rescan.js): every MIDIMaster tab leaves MIDI for a moment; one that cannot says why
    listenRescan(() => (this.deviceJob() ? 'a dump or recording is running (wait for it or stop it)'
      : this.device?.instance?.leaveAsks?.() ? `the ${[this.device.entry?.maker, this.device.entry?.model].filter(Boolean).join(' ') || 'device'} page has changes not sent or saved yet` : null));
    // core/ux.js start 'open' (decision D1): with no page asked for, the device used last opens at once
    if (UX.start === 'open' && !location.hash.replace(/^#\/?/, '')) {
      const t = continueTarget({ demo: this.demo, resume: UX.resumeLastPage });
      if (t && getDevice(t.id)?.openable) history.replaceState(null, '', `#/d/${encodeURIComponent(t.id)}`);
    }
    this.route();
    if (!this.demo) this.startMidi();
    // the files of the other pages come while nothing else is to be done
    const rest = () => { for (const key of ['settings', 'library']) Promise.resolve(SHELL_PAGES[key]()).catch(() => { /* asked for again when the page is opened */ }); };
    setTimeout(() => { if (typeof requestIdleCallback === 'function') requestIdleCallback(rest, { timeout: 4000 }); else rest(); }, 1500);
  }

  /**
   * MIDI has started (the transport's 'ready'): by startMidi, by Enable MIDI on a Connect page or by the port scan.
   * 'midi-ready' lets an open device select its ports (generic/module.js start()), whichever of them started it.
   */
  watchMidi() { this.real.on('ready', (access) => this.midiStarted(access)); }

  /** MIDI started: the controller inputs open, the open device selects its ports (generic/module.js start()). */
  midiStarted(access) {
    this.inputs.attach(access);
    this.emit('midi-ready');
    this.renderTop();
  }

  /** The parts of the frame that are not a page: connection link, messages, keys for the sidebar and the page. */
  startChrome() {
    const { conn, navToggle, navScrim, keyboard } = this.el;
    conn?.addEventListener('click', () => this.openConnection());
    conn?.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); this.openConnection(); } });
    // a message that sends the person to the Connect page offers the way there
    toastRule((text) => {
      const dev = this.device;
      const key = dev?.instance?.pages?.[0]?.key;
      if (!key || !/\bConnect page\b|Check the MIDI connection/.test(text)) return null;
      if (dev.page === key && !this.onShellPage) return null; // it is the page shown
      return { actions: [{ label: 'Open Connect', title: `Open the Connect page of the ${dev.entry.model}`, run: () => this.openConnection() }] };
    });
    // the session's messages behind the bell: an error that came while the person looked at the unit is still there
    const bell = document.getElementById('btn-messages'), panel = document.getElementById('msg-panel');
    if (bell && panel) this.messages = mountMessages(this, { bell, panel, count: document.getElementById('bell-count') });
    document.getElementById('skip-link')?.addEventListener('click', () => this.focusPage());
    navToggle?.addEventListener('click', () => this.toggleNav());
    // the search over everything (core/ui/palette.js): the button, and Ctrl+K / Cmd+K anywhere but over a dialog
    const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');
    const find = document.getElementById('btn-search');
    if (find && UX.searchKey) find.title = `Search pages, settings, actions and devices (${mac ? 'Cmd' : 'Ctrl'}+${UX.searchKey.toUpperCase()})`;
    find?.addEventListener('click', () => openSearch(this));
    window.addEventListener('keydown', (ev) => {
      if (!UX.searchKey || !(mac ? ev.metaKey : ev.ctrlKey) || ev.altKey || ev.shiftKey || ev.key.toLowerCase() !== UX.searchKey) return;
      ev.preventDefault(); // (not the browser's own search)
      if (!ev.repeat && !document.querySelector('wa-dialog[open], dialog[open]')) openSearch(this);
    });
    navScrim?.addEventListener('click', () => this.toggleNav(false));
    window.addEventListener('keydown', (ev) => {
      // F6: from the sidebar to the page and back
      if (ev.key === 'F6' && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
        ev.preventDefault();
        if (this.el.nav.contains(document.activeElement)) { this.toggleNav(false); this.focusPage(); } else this.focusNav();
      } else if (ev.key === 'Escape' && this.navOpen) { this.toggleNav(false); navToggle?.focus(); }
    });
    // messages in the corner stand above the audition keyboard, whatever its height
    const dockHeight = () => document.documentElement.style.setProperty('--dock-h', `${keyboard.hidden ? 0 : Math.round(keyboard.getBoundingClientRect().height)}px`);
    if (typeof ResizeObserver === 'function') new ResizeObserver(dockHeight).observe(keyboard);
    this.dockHeight = dockHeight;
    dockHeight();
  }

  /** Keyboard focus to the first control of the page (the skip link, F6). */
  focusPage() {
    const main = this.el.view;
    const first = [...main.querySelectorAll('button, a[href], input, select, textarea, [tabindex]')].find((x) => !x.disabled && x.tabIndex >= 0 && x.offsetParent !== null);
    (first || main).focus();
  }

  /** Keyboard focus to the sidebar: the entry of the page shown, else the first one. */
  focusNav() {
    if (this.el.nav.offsetParent === null) this.toggleNav(true); // a narrow window: the sidebar is a drawer
    (this.el.nav.querySelector('[aria-current="page"]') || this.el.nav.querySelector('button'))?.focus();
  }

  /** A narrow window (900 px and less) has the sidebar as a drawer over the page: open or close it. */
  toggleNav(open = !this.navOpen) {
    this.navOpen = !!open;
    this.el.app?.classList.toggle('nav-open', this.navOpen);
    if (this.el.navScrim) this.el.navScrim.hidden = !this.navOpen;
    this.el.navToggle?.setAttribute('aria-expanded', String(this.navOpen));
  }

  /**
   * The connection in the top bar, and "Open Connect" of a message: the open device's Connect page; with no device
   * open, the Connected card of the device list (its scan button gets the focus).
   */
  openConnection() {
    const dev = this.device;
    if (dev) { this.go(`#/d/${encodeURIComponent(dev.entry.id)}/${dev.instance.pages[0].key}`); return; }
    this.homeFocus = 'scan';
    this.go('#/');
  }

  /**
   * Native MIDI (the desktop app, or a page of the local server: core/midi/native.js) needs no permission and starts
   * at once; Web MIDI reconnects silently if permission was granted before. Settings or ?midi=web choose Web MIDI.
   */
  async startMidi() {
    const web = this.settings.get('midi.access') === 'web' || new URLSearchParams(location.search).get('midi') === 'web';
    const native = await this.real.detect({ web });
    if (!this.settings.get('midi.autoConnect') || this.real.access) return;
    try {
      if (!native) {
        if (!navigator.permissions || !this.real.supported) return;
        if ((await navigator.permissions.query({ name: 'midi', sysex: true })).state !== 'granted') return;
      }
      if (this.real.access) return;
      await this.real.init(); // 'ready' follows: midiStarted()
    } catch { /* the pages offer Enable MIDI */ }
  }

  keyboardApp() {
    const shell = this;
    const send = (b, at) => shell.send(b, at);
    return {
      client: { noteOn: (ch, n, v) => send([0x90 | ch, n, v]), noteOff: (ch, n) => send([0x80 | ch, n, 0]), sendNow: (b) => send(b), sendAt: send },
      played: (b) => shell.emit('audition', b),
      get connected() { return !!shell.transport.output; },
      get transport() { return shell.transport; },
      // no device open (core/ux.js keyboardWithoutDevice, decision D9): the keyboard is hidden, so its keys play nothing
      keyboardSettings: () => (shell.keyboardOff() ? { ...shell.settings.value.keyboard, computerKeys: false } : shell.settings.value.keyboard),
      get collapsed() { return shell.settings.get('keyboard.collapsed') ?? null; },
      set collapsed(v) { shell.settings.update({ keyboard: { collapsed: v } }); },
      error: (e, c, o) => shell.error(e, c, o),
    };
  }

  /** True while the audition keyboard has no device to play (and the decision is to hide it then). */
  keyboardOff() { return !UX.keyboardWithoutDevice && !this.device; }

  applyKeyboardVisibility() {
    this.el.keyboard.hidden = !this.settings.get('keyboard.show') || this.keyboardOff() || !!(this.device && this.device.instance.keyboard === false);
    this.keyboard?.layout();
    this.dockHeight?.();
  }

  send(bytes, at) {
    if (!this.transport.output) throw new Error('No MIDI output selected');
    this.transport.send(bytes, at);
  }

  /**
   * Panic (top right): stop what is waiting to go out and what is running, then all notes off. Clears the open
   * device's request queue and the MIDI inputs' pending sends, stops a port scan, name reads and the
   * connect-time reads; a running complete dump (or transfer) is kept unless the user says to stop it too.
   */
  async panic({ ask = true } = {}) {
    this.paceParams.clear();
    this.paceCC.clear();
    this._stopScan = true; // a running port scan stops after the port it is on
    const g = this.device?.instance?.context;
    const client = this.device?.instance?.client || g?.client;
    g?.stopOperations?.(); // name reads, connect-time reads (generic/module.js)
    if (!g?.stopOperations) client?.cancelAll?.('Stopped (panic)');
    this.keyboard.allOff();
    // def.panic: false: CC 120 and 123 are sound settings on this unit (Erica LXR-02), so only the held notes are ended.
    if (g?.def?.panic !== false) try { for (let ch = 0; ch < 16; ch++) { this.send([0xb0 | ch, 120, 0]); this.send([0xb0 | ch, 123, 0]); } } catch { /* no output */ }
    const job = this.deviceJob();
    if (job && ask && !this._panicAsking) {
      this._panicAsking = true;
      try {
        const what = job.kind === 'transfer' ? `${job.title} is running` : `A ${job.title.toLowerCase()} is running (${job.count} messages so far)`;
        if (await confirmDialog('Stop it too?', `${what}. Panic left it running. Stop it as well?${job.kind === 'transfer' ? '' : ' What has arrived is saved.'}`, 'Stop it', true)) job.stop(true);
      } finally { this._panicAsking = false; }
    }
  }

  // ------------------------------------------------------------ mapping a control to a MIDI input
  /** True when a controller input is chosen (Settings, MIDI inputs): controls offer "Map to a MIDI input". */
  canMapControls() { return slotsOf(this.settings.value.inputs).some((x) => x.port && x.enabled); }

  /**
   * Map parameter p of object obj (generic device module g) to a controller: the mapping dialog with the
   * parameter filled in and Learn started (editMapping's `learn` option); saved as one of the device's own
   * mappings (its Input mappings page). Called from a control's context menu (core/ui, agent A's hook).
   */
  async mapControl(g, obj, p) {
    if (!this.canMapControls()) { toast('First select a controller in Settings, MIDI inputs.', 'warn', 5000); return null; }
    const dev = g.host.device;
    const own = dev.value.inputMappings || [];
    const [{ editMapping }, { mappableParams }] = await Promise.all([import('../core/ui/mappings.js'), import('../devices/generic/views/inputs.js')]);
    const existing = own.find((m) => m.target?.type === 'param' && m.target.object === obj.key && m.target.param === p.key);
    const seed = existing || { id: newMappingId(), input: 'any', channel: 'any', cc: 1, target: { type: 'param', object: obj.key, param: p.key } };
    const m = await editMapping(this, seed, { params: mappableParams(g), deviceName: g.entry.model, learn: !existing });
    if (!m) return null;
    const list = (dev.value.inputMappings || []).filter((x) => x.id !== m.id && !(x.cc === m.cc && x.input === m.input && x.channel === m.channel));
    dev.update({ inputMappings: [...list, m] });
    toast(`${p.label}: CC ${m.cc} mapped.`, 'good');
    return m;
  }

  /** An error: a message that stays until it is closed (the person may be looking at the unit when it comes).
   *  opts.sticky: false: the page shows the error itself (the editor's banner), so the message goes after 8 s. */
  error(err, context = '', opts = {}) {
    console.error(err);
    toast(`${context ? context + ': ' : ''}${err?.message || err}`, 'bad', 8000, { sticky: opts.sticky !== false, actions: opts.actions });
  }

  // ------------------------------------------------------------ routing
  go(hash) {
    if (location.hash === hash) this.route(); else location.hash = hash;
  }

  // ------------------------------------------------------------ connected devices (devices/identify.js)
  /** Scan every MIDI port for devices; the result is kept and listed under Connected. */
  async scanConnected(onProgress) {
    if (!this.real.access) await this.real.init();
    const { scanPorts } = await import('../devices/identify.js');
    this._stopScan = false;
    const r = await scanPorts(this.real.access, { onProgress, shouldStop: () => this._stopScan });
    saveConnected(r);
    this.renderNav();
    this.emit('connected', r);
    return r;
  }

  /** Open a device found by the scan, on the ports it was found on. */
  openConnected(d, id = d.id) {
    if (id === d.id && d.engine) id = d.engine; // the answer named the engine too (identify.js)
    this.settings.device(id).update({ input: d.input || '', output: d.output || '' });
    this.go(`#/d/${encodeURIComponent(id)}`);
  }

  clearConnected() { saveConnected(null); this.renderNav(); this.emit('connected', null); }

  clearRecent() { clearRecent(); this.renderNav(); this.emit('recent'); }

  /** The open device's running background job (generic/dumpjob.js), or null. */
  deviceJob() { return this.device?.instance?.context?.job || null; }

  async route() {
    paletteOpen()?.close(); // (Back in the browser while the search is open)
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    // Settings, the Head Library and the monitor keep the device open; anything else closes it, which
    // stops a running dump: ask first (what arrived so far is kept)
    const keeps = ['settings', 'library', 'monitor'].includes(parts[0]) || (parts[0] === 'd' && parts[1] === this.device?.entry.id);
    const job = !keeps && this.deviceJob();
    // the open device's own question before it closes (its module's leaveAsks() / beforeLeave(), generic/module.js:
    // e.g. the Generator's result still in a user program: keep it there or put the backup back; false: stay)
    const asks = !keeps && !!this.device?.instance?.leaveAsks?.();
    if ((job || asks) && !this._leaving) {
      const back = this._lastHash ?? '#/';
      history.replaceState(null, '', back); // stay until the answer
      if (asks && !(await this.device.instance.beforeLeave())) return;
      const running = this.deviceJob(); // still running after the device's own question
      if (running) {
        const model = this.device.entry.title;
        // a job may give its own text (dumpjob.js job.leave); a transfer saves nothing in the Branch Library
        const text = running.leave ?? (running.kind === 'transfer'
          ? `${running.title} is running on the ${model}. Leaving the ${model} stops it.`
          : `A ${running.title.toLowerCase()} of the ${model} is running (${running.count} messages so far). Leaving the ${model} stops it. What has arrived is saved in its Branch Library.`);
        const ok = await confirmDialog('Leave the device?', text, 'Leave and stop it', true);
        if (!ok) return;
      }
      const target = `#/${parts.map(encodeURIComponent).join('/')}`;
      this._leaving = true; // the next route goes through
      if (location.hash === target) this.route(); else location.hash = target;
      return;
    }
    this._leaving = false;
    this._lastHash = location.hash || '#/';
    if (parts[0] === 'settings') return this.showShellPage('settings');
    if (parts[0] === 'library') return this.showShellPage('library'); // keeps an open device, like Settings
    if (parts[0] === 'monitor') return this.device ? this.showDevicePage('monitor') : this.showShellPage('monitor');
    if (parts[0] === 'd' && parts[1]) return this.openDevice(parts[1], parts[2]);
    if (KEDIT_PAGES.has(parts[0])) return this.openDevice('kurzweil-k2000', parts[0]);
    this.closeDevice();
    return this.showShellPage('home');
  }

  showShellPage(name) {
    if (this.navOpen) this.toggleNav(false); // the sidebar as a drawer (a narrow window) closes when a page opens
    this.view?.destroy?.();
    this.page = name;
    this.onShellPage = true; // a device may have a page of the same key ('settings')
    const main = clear(this.el.view);
    main.scrollTop = 0;
    const draw = (fn) => { try { this.view = fn(main, this) || null; } catch (err) { this.view = null; main.append(h('div.notice.bad', `Failed to open: ${err.message}`)); console.error(err); } };
    const page = (SHELL_PAGES[name] || SHELL_PAGES.home)();
    if (typeof page.then !== 'function') draw(page);
    else {
      this.view = null;
      const wait = h('div.boot-line', { role: 'status' }, h('span.spinner'), h('span', 'Loading the page'));
      main.append(wait);
      const here = () => wait.parentNode === main; // (another page was opened in the meantime: it took the line away)
      page.then((fn) => { if (here()) { clear(main); draw(fn); } }, (err) => {
        console.error(err);
        if (here()) clear(main).append(h('div.notice.bad', 'The files of this page did not load. Reload the page to try again.'));
      });
    }
    this.renderNav();
    this.renderTop();
  }

  // ------------------------------------------------------------ devices
  async openDevice(id, page, params = {}) {
    if (this.device?.entry.id === id) return this.showDevicePage(page || this.device.page || this.device.instance.pages[0].key, params);
    this.closeDevice();
    const pick = this._pick?.id === id ? this._pick : null; // chosen in the list of engines: the device it was chosen in, its place
    this._pick = null;
    this._engineHost = pick?.host || null;
    this._enginePlace = pick?.place || null;
    const entry = getDevice(id);
    if (!entry) { toast(`Unknown device "${id}"`, 'warn'); this.go('#/'); return; }
    if (!entry.openable) { toast(`${entry.title} has no MIDI, so there is nothing to edit.`, 'warn'); this.go('#/'); return; }
    let module;
    let instance;
    let host;
    try {
      module = await loadModule(id);
      host = this.makeHost(entry, await loadDef(id));
      instance = await module.create(host);
    } catch (err) {
      // a module the editor needs did not load: the page holds older files than the server now has (reload), or the
      // server sends an older or missing file (a partial upload, a cache in front of it); the browser's own message
      // says which file and which name
      if (/does not provide an export named|Failed to fetch dynamically imported module|Importing a module script failed/i.test(String(err?.message))) {
        console.error(err);
        toast(`Opening ${entry.title}: ${err.message}. The files the server sends do not match each other. Reload the page (Ctrl+Shift+R). If that does not help, the server has an older copy of that file.`, 'bad', 15000);
      } else this.error(err, `Opening ${entry.title}`);
      this.transport = this.real;
      this.go('#/');
      return;
    }
    this.device = { entry: { ...entry, title: this.deviceTitle(id, module.title || entry.title, host) }, module, instance, host, page: null, docks: [] };
    rememberDevice(id);
    keepStartCards();
    this.applyKeyboardVisibility();
    this.keyboard.setChannel(host.device.value.channel ?? 0);
    this.mountDocks();
    this.renderNav();
    // no page asked for: the page shown last when the ports are remembered (core/ux.js resumeLastPage, decision D11),
    // else Connect; showDevicePage falls back to Connect when that page is no longer there
    const resume = resumePage(host.device.value, { demo: this.demo, resume: UX.resumeLastPage });
    this.showDevicePage(page || resume || instance.pages[0].key, params);
  }

  // ------------------------------------------------------------ the engines of a device (devices/engines.js)
  /** The device whose engines stand beside `id`: the one it was chosen in, else its own host; null: a device without engines. */
  engineHost(id = this.device?.entry.id) {
    const picked = enginesOf(this._engineHost)?.engines.some((e) => e.id === id) ? this._engineHost : null;
    return picked || hostOf(id) || (enginesOf(id) ? id : null);
  }
  /** The engine shown under `host`: its key, '' for the unit's own. */
  engineKey(host, id = this.device?.entry.id, device = this.device?.host?.device) {
    const { engines } = enginesOf(host);
    if (id !== host) return engines.find((e) => e.id === id)?.key ?? '';
    const key = device?.value?.engine;
    return engines.some((e) => !e.id && e.key === key) ? key : '';
  }
  deviceTitle(id, title, device = null) {
    const host = this.engineHost(id), key = host ? this.engineKey(host, id, device?.device) : '';
    return key ? `${getDevice(host).title}, ${enginesOf(host).engines.find((e) => e.key === key).label}` : title;
  }
  /** What the unit said about its engines, while the same ports are open; undefined: not asked. */
  enginesFound(host) {
    const x = this._engines, t = this.transport;
    return x && x.host === host && t === this.real && x.input === t.input?.name && x.output === t.output?.name ? x.found : undefined;
  }
  /** The row under the name of the unit: which engine is shown, and what the unit holds. */
  engineRow() {
    const host = this.engineHost();
    if (!host) return null;
    const found = this.enginesFound(host), current = this.engineKey(host), model = getDevice(host).model;
    const connected = !!this.transport.output && !this.demo, all = this._allEngines === host;
    const c = engineChoices(host, { found, current, place: this._enginePlace, all, demo: this.demo, connected });
    const mine = c.list.find((x) => x.value === c.current), run = runningNote(host, found, current, model);
    const sel = h('select', { id: 'engine-choice', 'aria-label': `Engine of the ${model}`, title: 'The pages of this engine open on the same connection', onchange: () => { this.chooseEngine(c.list.find((x) => x.value === sel.value)); } },
      c.list.map((x) => h('option', { value: x.value, selected: x.value === c.current, disabled: !!x.off }, x.label)));
    const asks = connected && !!this.device.instance.context?.def?.engines?.find;
    return h('div.nav-engine', sel,
      run ? h('div.small.c-warn', { role: 'status' }, run) : null,
      mine?.note ? h('div.small.muted', mine.note) : null,
      c.reason && (!connected || found !== undefined) ? h('div.small.muted', c.reason) : null,
      c.canShowAll || asks ? h('div.row',
        c.canShowAll ? h('button.btn.small', { type: 'button', 'aria-pressed': String(all), title: all ? 'List only what the unit reports' : 'Also list engines that the unit does not report', onclick: () => { this._allEngines = all ? null : host; this.renderNav(); } }, all ? 'Show installed engines' : 'Show all engines') : null,
        asks ? h('button.btn.small', { type: 'button', title: `Ask the ${model} again which engines it has. This changes nothing in it.`, onclick: () => { this.device?.instance.context?.askEngines(true).catch((err) => this.error(err, 'Engines')); } }, 'Ask again') : null) : null);
  }
  /** Open the pages of an engine (an item of engineChoices) on the connection that is open. */
  async chooseEngine(x) {
    const host = this.engineHost(), here = this.device;
    if (!host || !x || x.off) return;
    const job = this.deviceJob();
    if (job) { toast(`${job.title} is running. Wait for it, or stop it first.`, 'warn'); this.renderNav(); return; }
    const id = x.id || host, page = this.onShellPage ? here.page : this.page;
    const pick = { id, host, place: x.place || null };
    const to = this.settings.device(id);
    if (x.bank !== undefined) to.update({ views: { patch: { bank: x.bank } } });
    if (id === here.entry.id) {
      if (x.key === this.engineKey(host)) { this._enginePlace = pick.place; if (x.bank !== undefined && page === 'patch') { delete here.instance.context?.viewState?.patch?.bank; this.showDevicePage('patch'); } this.renderNav(); return; }
      if (here.instance.leaveAsks?.() && !(await here.instance.beforeLeave())) { this.renderNav(); return; }
      here.host.device.update({ engine: x.key });
      this._pick = pick;
      await this.reopenDevice(page);
      return;
    }
    if (id === host) to.update({ engine: '' });
    // the ports that are open come along; the rest only where this engine has no value of its own
    const t = this.transport, from = here.host.device.value, own = storedDevice(id);
    // an engine with a MIDI port of its own keeps it, and the unit keeps its own; without one yet, the Connect page opens
    const apart = !!(x.ownPort || engineOf(here.entry.id, host)?.ownPort);
    if (!apart && t === this.real && t.output) {
      const port = { input: t.input?.name || '', output: t.output.name };
      to.update({ ...port, ...(own.channel === undefined ? { channel: from.channel ?? 0 } : {}),
        ...(!enginesOf(host).ownIds && own.deviceId === undefined && from.deviceId != null ? { deviceId: from.deviceId } : {}),
        ...(from.speed && from.speed.port === port.output && own.speed?.port !== port.output ? { speed: from.speed } : {}) });
    }
    this._pick = pick;
    this.go(`#/d/${encodeURIComponent(id)}/${apart && !own.output && !this.demo ? 'intro' : page}`);
    if (this.device === here) this.renderNav(); // (a question before leaving: the list shows the open engine meanwhile)
  }

  /** Close the open device and open it again on `page`: a setting changed that changes its pages (def.variant). */
  async reopenDevice(page) {
    const id = this.device?.entry.id;
    if (!id) return;
    this.closeDevice();
    await this.openDevice(id, page);
  }

  closeDevice() {
    if (!this.device) return;
    this.view?.destroy?.();
    this.view = null;
    for (const d of this.device.docks) d.api?.destroy?.();
    if (this.settings.get('midi.panicOnClose')) { try { this.panic(); } catch { /* ignore */ } }
    try { this.device.instance.destroy?.(); } catch (err) { console.error(err); }
    this.keyboard.allOff();
    this.transport = this.real;
    this.device = null;
    this.exclusive = false;
    this.online = false;
    clear(this.el.docks).hidden = true;
    clear(this.el.dockButtons);
    clear(this.el.status);
    this.el.busy.hidden = true;
    this.applyKeyboardVisibility();
  }

  showDevicePage(key, params = {}) {
    if (!this.device) return;
    const { instance, entry } = this.device;
    key = instance.oldPages?.[key] ?? key; // a bookmark or a kept page of an earlier editor
    if (this.navOpen) this.toggleNav(false);
    this.view?.destroy?.();
    const main = clear(this.el.view);
    main.scrollTop = 0;
    if (key !== 'monitor' && !instance.pages.some((p) => p.key === key)) key = instance.pages[0].key;
    let failed = false;
    try {
      this.view = key === 'monitor' ? monitorView(main, this) : instance.render(key, main, params) || null;
    } catch (err) {
      console.error(err);
      failed = true;
      this.view = null;
      main.append(h('div.notice.bad', `Failed to open view: ${err.message}`));
    }
    this.device.page = key;
    this.page = key;
    this.onShellPage = false;
    // remembered for the next time the device opens, and for Continue on the device list (the label is shown there);
    // not a page that failed to open
    if (key !== 'monitor' && !failed) {
      const dev = this.device.host?.device;
      const label = instance.pages.find((p) => p.key === key)?.label || '';
      // lastWorkPage: the last page that is not the first one (Connect), which the Connect page offers as the next step
      const work = key !== instance.pages[0]?.key && dev?.value?.lastWorkPage !== key ? { lastWorkPage: key } : null;
      if (dev?.update && (dev.value.lastPage !== key || dev.value.lastPageLabel !== label || work)) dev.update({ lastPage: key, lastPageLabel: label, ...work });
    }
    const hash = `#/d/${encodeURIComponent(entry.id)}/${key}`;
    if (location.hash !== hash) history.replaceState(null, '', hash);
    this.renderNav();
    this.renderTop();
  }

  /** `def`: the definition of the device; its defaultChannel (0-15) is the channel until the user chooses one. */
  makeHost(entry, def = null) {
    const shell = this;
    const dev = this.settings.device(entry.id, { input: '', output: '', channel: (def?.defaultChannel ?? 0) & 15, deviceId: entry.defaultDeviceId ?? null });
    const words = `${entry.maker} ${entry.model}`.split(/[^A-Za-z0-9]+/).filter((w) => w.length > 2);
    const hint = words.length ? new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i') : null;
    return {
      entry,
      shell,
      settings: this.settings,
      device: dev,
      library,
      toast,
      get transport() { return shell.transport; },
      get keyboard() { return shell.keyboard; },
      get demo() { return shell.demo; },
      get exclusive() { return shell.exclusive; },
      set exclusive(v) { shell.exclusive = !!v; },
      get online() { return shell.online; },
      /** Replace the MIDI transport for this module (demo mode). */
      useTransport(t) { shell.transport = t; shell.renderTop(); },
      nav: (page, params) => shell.showDevicePage(page, params),
      reopen: (page) => shell.reopenDevice(page),
      /** What the unit holds (def.engines, generic/module.js askEngines); null for a device without engines. */
      engines: (() => {
        const owner = shell.engineHost(entry.id);
        return !owner ? null : {
          host: owner,
          get key() { return shell.engineKey(owner, entry.id, dev); },
          get found() { return shell.enginesFound(owner); },
          set(found) { const t = shell.transport; shell._engines = { host: owner, input: t.input?.name, output: t.output?.name, found }; shell.renderNav(); },
        };
      })(),
      error: (err, ctx, opts) => shell.error(err, ctx, opts),
      setStatus(nodes) { clear(shell.el.status).append(...[].concat(nodes || [])); },
      setOnline(v) { shell.online = v; shell.renderTop(); },
      setBusy(n, text) {
        shell.el.busy.hidden = !n;
        shell.el.busy.classList.toggle('link', !!shell.deviceJob());
        const say = text || (n > 1 ? `${n} queued` : `Talking to the ${entry.model}`);
        shell.el.busyText.textContent = say;
        // (a narrow window cuts the text: the tooltip has all of it)
        shell.el.busy.title = shell.deviceJob() ? `${say}. Show it on the Branch Library page.` : say;
      },
      async ensureMidi() {
        if (shell.transport !== shell.real) return true;
        if (!shell.real.access) await shell.real.init();
        return true;
      },
      /** Open this device's ports (remembered names, global defaults, or a name match). */
      async connectPorts(names = {}) {
        if (shell.transport !== shell.real) { shell.transport.open?.(); shell.renderTop(); return { input: shell.transport.input, output: shell.transport.output }; }
        await this.ensureMidi();
        const m = shell.settings.value.midi;
        const r = shell.real.autoSelect({ input: names.input ?? dev.value.input, output: names.output ?? dev.value.output, defaultInput: m.defaultInput, defaultOutput: m.defaultOutput, hint, prefer: names.prefer, outputOnly: names.outputOnly });
        dev.update(names.outputOnly ? { output: r.output?.name || '' } : { input: r.input?.name || '', output: r.output?.name || '' });
        shell.renderTop();
        return r;
      },
      rememberPorts({ input, output }) { dev.update(input === undefined ? { output } : { input, output }); shell.renderTop(); },
      setChannel(ch) { dev.update({ channel: ch }); shell.keyboard.setChannel(ch); },
    };
  }

  mountDocks() {
    const { instance } = this.device;
    for (const spec of instance.docks || []) {
      const container = h('div.dock-panel');
      this.el.docks.append(container);
      const api = spec.mount(container);
      const btn = h('button.icon-btn.toggle', { title: `Show or hide the ${spec.label}`, onclick: () => api.toggle() }, iconEl(spec.icon || '▣'), h('span', spec.label));
      this.el.dockButtons.append(btn);
      const sync = () => {
        btn.classList.toggle('on', api.isOpen);
        this.el.docks.hidden = !this.device?.docks.some((d) => d.api.isOpen);
        this.renderNav();
      };
      api.onToggle?.(sync);
      this.device.docks.push({ spec, api, button: btn });
      if (api.wasOpen) api.open({ quiet: true });
      sync();
    }
  }

  // ------------------------------------------------------------ chrome
  renderNav() {
    const nav = clear(this.el.nav);
    const item = (label, icon, active, onclick, extra = {}) => h('button' + (active ? '.active' : ''), { onclick, 'aria-current': active ? 'page' : undefined, ...extra }, h('span.nav-ico', iconEl(icon)), h('span.nav-label', label));
    if (this.device && UX.navGroups) { this.renderDeviceNav(nav, item); return; }
    if (this.device) {
      const { entry, instance } = this.device;
      nav.append(
        item('All devices', '‹', false, () => this.go('#/'), { class: 'nav-back' }),
        this.navHead(entry),
        ...instance.pages.map((p) => item(p.label, p.icon || '•', !this.onShellPage && this.page === p.key, () => this.showDevicePage(p.key), { dataset: { page: p.key } })),
        h('div.nav-sep'),
        ...this.device.docks.map((d) => item(d.spec.label, d.spec.icon || '▣', d.api.isOpen, () => d.api.toggle(), { title: `Show or hide the ${d.spec.label} beside any page` })),
        item('MIDI Monitor', '≡', this.page === 'monitor', () => this.showDevicePage('monitor')),
        item('Head Library', '❖', this.page === 'library', () => this.go('#/library')),
        item('Settings', '⚙', this.onShellPage && this.page === 'settings', () => this.go('#/settings')));
      return;
    }
    nav.append(
      item('Devices', 'grip', this.page === 'home', () => this.go('#/')),
      item('Head Library', '❖', this.page === 'library', () => this.go('#/library')),
      item('MIDI Monitor', '≡', this.page === 'monitor', () => this.go('#/monitor')),
      item('Settings', '⚙', this.page === 'settings', () => this.go('#/settings')));
    // the person's own picks (the star on a device card): they stay, whatever was opened since
    const pinned = listedIds(pinnedDevices()).map(getDevice).filter((d) => d?.openable);
    if (pinned.length) {
      nav.append(h('div.nav-sep'), h('div.nav-head', 'My devices'));
      for (const d of pinned) nav.append(item(d.title, 'star', false, () => this.go(`#/d/${d.id}`)));
    }
    const recent = listedIds(recentDevices()).map(getDevice).filter(Boolean);
    if (recent.length) {
      nav.append(h('div.nav-sep'), h('div.nav-head.nav-head-row', h('span', 'Recent'),
        h('button.nav-clear', { title: 'Clear the list of recently opened devices', onclick: (ev) => { ev.stopPropagation(); this.clearRecent(); } }, 'Clear')));
      for (const d of recent) nav.append(item(d.title, '·', false, () => this.go(`#/d/${d.id}`)));
    }
    // devices found by the last port scan (the device list, Find my units)
    const found = (connectedDevices()?.devices || []).filter((d) => d.id && getDevice(d.id));
    if (found.length) {
      nav.append(h('div.nav-sep'), h('div.nav-head', 'Connected'));
      for (const d of found) nav.append(item(getDevice(d.id).title, '◉', false, () => this.openConnected(d), { title: `${d.output}${d.input && d.input !== d.output ? ` / ${d.input}` : ''}: ${d.detail || ''}` }));
    }
  }

  navHead(entry) {
    const unit = getDevice(this.engineHost(entry.id)) || entry;
    return h('div.nav-device', h('div.nav-maker', unit.maker), h('div.nav-model', unit.model), this.engineRow());
  }

  /** The sidebar of an open device: Connect with the state of the connection, then the pages in groups (navgroups.js). */
  renderDeviceNav(nav, item) {
    const { entry, instance, docks } = this.device;
    const [first] = instance.pages;
    const page = (p) => item(p.label, p.icon || '•', !this.onShellPage && this.page === p.key, () => this.showDevicePage(p.key), { dataset: { page: p.key } });
    const connect = page(first);
    this.navDot = connect.appendChild(h('span.dot.nav-dot'));
    this.renderNavDot();
    nav.append(item('All devices', '‹', false, () => this.go('#/'), { class: 'nav-back' }),
      this.navHead(entry), connect);
    const more = {
      library: [item('Head Library', '❖', this.onShellPage && this.page === 'library', () => this.go('#/library'))],
      tools: [...docks.map((d) => item(d.spec.label, d.spec.icon || '▣', d.api.isOpen, () => d.api.toggle(), { title: `Show or hide the ${d.spec.label} beside any page` })),
        item('MIDI Monitor', '≡', this.page === 'monitor', () => this.showDevicePage('monitor'))],
    };
    for (const g of navGroups(instance.pages)) {
      const items = [...g.pages.map(page), ...(more[g.key] || [])];
      const id = `nav-${g.key}`;
      let head = h('div.nav-head', { id }, g.label), shown = items;
      if (g.key === 'tools') { // it folds to its name; the page that is shown stays in view
        const folded = !!this.settings?.get('nav.toolsFolded');
        if (folded) shown = items.filter((x) => x.classList.contains('active'));
        head = h('button.nav-head.nav-fold', { id, type: 'button', 'aria-expanded': String(!folded), title: folded ? 'Show the tools' : 'Hide the tools',
          onclick: () => { this.settings.update({ nav: { toolsFolded: !folded } }); this.renderNav(); this.el.nav.querySelector?.('.nav-fold')?.focus?.(); } }, h('span', g.label), iconEl('chevron-down'));
      }
      nav.append(head, h('div.nav-group', { role: 'group', 'aria-labelledby': id }, shown));
    }
    nav.append(h('div.nav-sep'), item('Settings', '⚙', this.onShellPage && this.page === 'settings', () => this.go('#/settings')));
  }

  /** The open device sends no MIDI back (def.sendOnly). */
  get sendOnly() { return !!this.device?.instance?.context?.def?.sendOnly; }

  /** The state of the connection, as the top bar shows it: [the dot's class, what it says]. */
  connState() {
    const t = this.transport;
    if (!t.access && t === this.real) return ['off', 'MIDI is off'];
    if (!t.output && !t.input) return ['none', 'no MIDI port'];
    if (t.link === 'lost') return ['wait', 'reconnecting'];
    if (t.link === 'missing') return ['none', 'not connected'];
    if (this.sendOnly) return ['half', 'sends only: the unit gives no answer'];
    return this.online ? ['on', 'the unit answers'] : [t.output ? 'half' : 'none', 'no answer yet'];
  }
  renderNavDot() {
    const el = this.navDot;
    if (!el) return;
    const [cls, text] = this.connState();
    if (el.dataset.state === cls) return;
    el.dataset.state = cls;
    el.className = `dot nav-dot ${cls}`;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', text);
    el.title = `${text[0].toUpperCase()}${text.slice(1)}.`;
  }

  renderTop() {
    this.renderNavDot();
    const conn = clear(this.el.conn);
    const t = this.transport;
    clear(this.el.crumb).append(this.device ? [h('span.crumb-sep', '/'), h('b', this.device.entry.title)] : '');
    // the connection is a link: to the open device's Connect page, else to the Connected card of the device list
    const where = this.device ? `Open the Connect page of the ${this.device.entry.model}.` : 'Show the connected units on the device list.';
    // the state by shape as well as colour (css/app.css .conn .dot): MIDI off a hollow dot with a slash, not
    // connected a hollow dot, reconnecting a ring that turns, ports selected a half dot, the unit answers a full dot
    if (!t.access && t === this.real) { conn.append(h('span.dot.off'), h('span', 'MIDI off')); conn.title = `MIDI is off. ${where}`; }
    else if (!t.output && !t.input) { conn.append(h('span.dot.none'), h('span', 'No ports')); conn.title = `No MIDI port is selected. ${where}`; }
    else {
      // one name when the input and the output have the same one; else the input, an arrow, the output
      const inName = t.input?.name || '', outName = t.output?.name || '';
      const state = t.link === 'lost' ? ' (reconnecting)' : t.link === 'missing' ? ' (not connected)' : '';
      const ports = this.sendOnly && !inName ? [h('span', `${outName}${state}`)] : inName && inName === outName ? [h('span', `${inName}${state}`)]
        : [h('span', inName || '-'), iconEl('arrow-right', { label: 'to' }), h('span', `${outName || '-'}${state}`)];
      conn.append(h('span.dot' + (t.link === 'lost' ? '.wait' : t.link === 'missing' ? '.none' : this.online ? '.on' : t.output ? '.half' : '.none')),
        this.demo && t !== this.real ? h('span.badge.live', 'DEMO') : null, h('span.conn-ports', ports));
      conn.title = `Input: ${inName || 'none'}. Output: ${outName || 'none'}.${state ? ` ${t.link === 'lost' ? 'Reconnecting.' : 'Not connected.'}` : ''} ${where}`;
    }
  }
}
