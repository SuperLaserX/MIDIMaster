// Rescan ports: make the browser look for MIDI devices again.
//
// A page cannot ask Chrome to re-scan its MIDI ports, and Chrome can miss a device that arrives after its MIDI
// started (the microX on Korg's own USB driver, 2026-12-22): Refresh only re-reads Chrome's own list, and a reload
// starts the page again before Chrome has let its MIDI go. Chrome stops its MIDI within about a second once no page
// uses it (checked in Chrome 159: every port is released), and the next page to ask starts it again with a fresh
// scan. So Rescan takes every MIDIMaster tab (or the desktop app's window) to rescan.html, a page without MIDI,
// for a moment, and each comes back to where it was.
//
// A tab that cannot leave (a dump or recording running, unsaved changes) stops the rescan, and the user is told
// which. Another site that uses MIDI keeps Chrome's MIDI running: the note on the page says so. Native MIDI (native.js)
// reads the system's list itself (transport.rescan): nothing reloads then.

const CHANNEL = 'midimaster-midi';
const ASK_MS = 350; // the other tabs answer within this
export const PAUSE_MS = 1500; // Chrome released every port within 1 s in the tests

let leaveCheck = () => null; // why this tab cannot leave now, or null (set by the shell)
let channel = null;
let tabId = Math.random().toString(36).slice(2);

/** The page that waits without MIDI, then comes back to `back`. */
export const rescanUrl = (back, base = globalThis.location?.href) => {
  const u = new URL('rescan.html', base);
  u.searchParams.set('back', back);
  return u.href;
};

/** Where rescan.html goes back to: `back` when it is a page of this app (not rescan.html itself), else the start page. */
export function backUrl(search, href) {
  try {
    const base = new URL(href);
    const u = new URL(new URLSearchParams(search).get('back') || './', base);
    // scheme and host, not origin: an app:// origin reads "null" where the scheme is not registered as standard
    if (u.protocol === base.protocol && u.host === base.host && !/rescan\.html$/.test(u.pathname)) return u.href;
  } catch { /* the start page */ }
  return new URL('./', href).href;
}

function leave() {
  const loc = globalThis.location;
  if (!loc) return;
  loc.replace(rescanUrl(loc.href));
}

/**
 * Start answering other MIDIMaster tabs (once, by the shell). check(): why this tab cannot leave now (a short
 * reason), or null.
 */
export function listenRescan(check, { Channel = globalThis.BroadcastChannel, go = leave } = {}) {
  leaveCheck = check || leaveCheck;
  if (!Channel) return null;
  channel?.close?.();
  channel = new Channel(CHANNEL);
  channel.onmessage = (e) => {
    const m = e.data || {};
    if (m.from === tabId) return;
    if (m.type === 'ask') channel.postMessage({ type: 'state', to: m.from, from: tabId, busy: leaveCheck() || null });
    else if (m.type === 'go') go();
  };
  return channel;
}

/**
 * Rescan the MIDI ports. Returns {ok: true, how: 'native' | 'browser'} or {ok: false, reason}. With 'browser', this
 * tab and every other MIDIMaster tab are on their way to rescan.html and come back by themselves.
 */
export async function rescanPorts({ transport = null, Channel = globalThis.BroadcastChannel, go = leave, askMs = ASK_MS } = {}) {
  if (typeof transport?.rescan === 'function') {
    const job = transport.rescanBlock?.(); // it opens the ports in use afresh
    if (job) return { ok: false, reason: `Rescan would cut it off: ${job}.` };
    await transport.rescan();
    return { ok: true, how: 'native' };
  }
  const own = leaveCheck();
  if (own) return { ok: false, reason: `Rescan reloads MIDIMaster, and ${own}.` };
  if (Channel) {
    const ch = channel || new Channel(CHANNEL);
    const busy = [];
    const prev = ch.onmessage;
    ch.onmessage = (e) => {
      const m = e.data || {};
      if (m.type === 'state' && m.to === tabId && m.busy) busy.push(m.busy);
      else prev?.call(ch, e);
    };
    ch.postMessage({ type: 'ask', from: tabId });
    await new Promise((r) => setTimeout(r, askMs));
    ch.onmessage = prev;
    if (busy.length) {
      if (ch !== channel) ch.close?.();
      return { ok: false, reason: `Rescan reloads every MIDIMaster tab, and in another tab ${busy[0]}.` };
    }
    ch.postMessage({ type: 'go', from: tabId });
    if (ch !== channel) ch.close?.();
  }
  go();
  return { ok: true, how: 'browser' };
}

/** For tests: a fresh tab id and no listener. */
export function _reset() { channel?.close?.(); channel = null; leaveCheck = () => null; tabId = Math.random().toString(36).slice(2); }
