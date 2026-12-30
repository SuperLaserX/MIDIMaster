// The serial ports that the app's own pages may open (Web Serial: js/core/link/webserial.js): exactly these units, asked for by
// our own origin, and no other port. Without Electron in it, so that tests/webserial.test.js can check the rules.
export const SERIAL_UNITS = [{ vendorId: 0x16d0, productId: 0x0cb5 }, { vendorId: 0x16d0, productId: 0x0e6f }, { vendorId: 0x0a67, productId: 0x5023 }, { vendorId: 0x0a67, productId: 0x5123 }]; // Twisted Electrons hapiNES L, Deton8; ASM Leviasynth Keyboard, Desktop

/** The USB ids of a port as Electron gives it: numbers as text, or only inside the instance name of Windows. */
export function serialIds(p) {
  const id = (v) => (typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : null);
  const v = id(p?.vendorId ?? p?.vendor_id), n = id(p?.productId ?? p?.product_id); if (v !== null && n !== null) return { vendorId: v, productId: n };
  const m = /VID_([0-9A-F]{4})&PID_([0-9A-F]{4})/i.exec(p?.deviceInstanceId ?? p?.device_instance_id ?? ''); return m ? { vendorId: parseInt(m[1], 16), productId: parseInt(m[2], 16) } : null;
}
export const serialUnit = (p) => { const i = serialIds(p); return !!i && SERIAL_UNITS.some((u) => u.vendorId === i.vendorId && u.productId === i.productId); };
/** setDevicePermissionHandler for `serial` */
export const mayOpen = (d, ourOrigin) => d?.deviceType === 'serial' && ourOrigin(d.origin) && serialUnit(d.device);
/** select-serial-port: the page's own ids were asked for already; '' says no. */
export const choose = (ports, url, ours) => (ours(url) ? (ports || []).find(serialUnit)?.portId : null) ?? '';
