// Global settings shared by every device module, plus per-device settings.

import { Emitter } from './emitter.js';

const KEY = 'midimaster.settings';
const DEVICE_KEY = (id) => `midimaster.device.${id}`;

export const SETTING_DEFAULTS = {
  theme: 'system', // system | dark | light
  accent: '#f2b544',
  fontScale: 1,
  density: 'comfortable', // comfortable | compact
  midi: {
    access: 'auto', // auto (native MIDI where there is one, else Web MIDI) | web
    autoConnect: true,
    defaultInput: '',
    defaultOutput: '',
    sysexGap: 150, // ms between SysEx messages
    replyTimeout: 2500,
    bytesPerSecond: 2900, // effective throughput for timeouts of long transfers
    sdsPacketGap: 45, // ms between Sample Dump packets when the device does not handshake
    panicOnClose: true,
    filterRealtime: true, // hide clock and active sensing in the monitor
  },
  // collapsed: the bar without the keys; null = by itself (without keys in a window under 760 px high)
  keyboard: { show: true, collapsed: null, channel: 0, velocity: 100, octave: 3, computerKeys: true, patternBpm: 120 },
  // MIDI inputs (core/midi/inputs.js): up to 4 controllers; global controller mappings
  inputs: {
    slots: Array.from({ length: 4 }, (_, i) => ({ port: '', enabled: true, thru: true, channel: i })), // input n -> channel n
    mappings: [],
  },
  monitor: { maxEntries: 400 },
  nav: { toolsFolded: false }, // the group Tools of the sidebar shows its name only
};

function merge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' ? merge(base[k], v) : v;
  }
  return out;
}

function load(key, defaults) {
  try { return merge(defaults, JSON.parse(localStorage.getItem(key) || '{}')); } catch { return merge(defaults, {}); }
}

function store(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
}

export class Settings extends Emitter {
  constructor() {
    super();
    this.value = load(KEY, SETTING_DEFAULTS);
  }

  get(path) { return path.split('.').reduce((o, k) => o?.[k], this.value); }

  /** Merge a patch, e.g. {midi: {sysexGap: 200}}, save it and notify listeners. */
  update(patch) {
    this.value = merge(this.value, patch);
    store(KEY, this.value);
    this.emit('change', this.value, patch);
  }

  reset() {
    this.value = merge(SETTING_DEFAULTS, {});
    store(KEY, this.value);
    this.emit('change', this.value, this.value);
  }

  export() { return JSON.stringify(this.value, null, 2); }

  import(json) { this.value = merge(SETTING_DEFAULTS, JSON.parse(json)); store(KEY, this.value); this.emit('change', this.value, this.value); }

  /** Settings of one device (ports, device ID, channel...). */
  device(id, defaults = {}) {
    const self = this;
    let value = load(DEVICE_KEY(id), defaults);
    return {
      get value() { return value; },
      update(patch) { value = merge(value, patch); store(DEVICE_KEY(id), value); self.emit('device', id, value); },
    };
  }
}

/** Recently opened devices (most recent first). */
export function recentDevices() {
  try { return JSON.parse(localStorage.getItem('midimaster.recent') || '[]'); } catch { return []; }
}

export function rememberDevice(id) {
  const list = [id, ...recentDevices().filter((x) => x !== id)].slice(0, 8);
  store('midimaster.recent', list);
}

/** Forget the recently opened devices (the list on the front page and in the sidebar). */
export function clearRecent() { store('midimaster.recent', []); }

/** The last port scan (js/devices/identify.js): {at, devices: [...], silent, busy} or null. */
export function connectedDevices() {
  try { return JSON.parse(localStorage.getItem('midimaster.connected') || 'null'); } catch { return null; }
}
export function saveConnected(scan) { store('midimaster.connected', scan); }

// ------------------------------------------------------------ where the person was
/** The settings of one device as they are stored (no defaults): for pages that list devices without opening them. */
export function storedDevice(id) {
  try { const v = JSON.parse(localStorage.getItem(DEVICE_KEY(id)) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}

/**
 * The page a device opens on when none is asked for: the page it showed last (value.lastPage), when its ports are
 * remembered or a simulated unit answers (demo); else null, which means its first page, Connect. resume: false
 * always gives null (core/ux.js resumeLastPage). The shell falls back to Connect when that page no longer exists.
 */
export function resumePage(value, { demo = false, resume = true } = {}) {
  if (!resume || !value || typeof value.lastPage !== 'string' || !value.lastPage) return null;
  return demo || value.input || value.output ? value.lastPage : null;
}

/** Where "Continue" leads: {id, page, label} of the device opened last (page null: its Connect page), or null. */
export function continueTarget(opts = {}) {
  const list = recentDevices();
  const id = Array.isArray(list) ? list[0] : null;
  if (typeof id !== 'string' || !id) return null;
  const v = storedDevice(id);
  const page = resumePage(v, opts);
  return { id, page, label: page && typeof v.lastPageLabel === 'string' ? v.lastPageLabel : '' };
}

/** The person's own picks ("My devices" on the device list): device ids, in the order they were pinned. */
export function pinnedDevices() {
  try { const l = JSON.parse(localStorage.getItem('midimaster.pinned') || '[]'); return Array.isArray(l) ? [...new Set(l.filter((x) => typeof x === 'string' && x))] : []; } catch { return []; }
}

/** Pin a device (on) or take the pin away; returns the new list. */
export function setPinned(id, on) {
  const list = pinnedDevices().filter((x) => x !== id);
  if (on) list.push(id);
  store('midimaster.pinned', list);
  return list;
}

/** What a page keeps between sessions (the filters of the device list and of the Head Library): an object, or {}. */
export function pageState(name) {
  try { const v = JSON.parse(localStorage.getItem(`midimaster.${name}`) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
export function savePageState(name, value) { store(`midimaster.${name}`, value); }

/**
 * What js/shell/early.js shows before the device list is loaded: {counts: the line under the title, cards: {id: {maker,
 * model, type}}} of the recent and the pinned devices (js/shell/home.js keepStartCards).
 */
export function startCards() {
  const v = pageState('startCards');
  return { counts: typeof v.counts === 'string' ? v.counts : '', cards: v.cards && typeof v.cards === 'object' ? v.cards : {} };
}
export function saveStartCards(value) { savePageState('startCards', value); }
