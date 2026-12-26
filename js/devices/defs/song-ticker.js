// A steady tick for a player that sends timed messages: a worker's timer (a hidden page's own timers slow to once a second
// or a minute), else the page's. Returns the function that ends it.
export function ticker(fn, ms) {
  if (typeof Worker === 'function' && typeof URL?.createObjectURL === 'function') {
    try {
      const url = URL.createObjectURL(new Blob(['let t;onmessage=(e)=>{clearInterval(t);if(e.data)t=setInterval(()=>postMessage(0),e.data)}'], { type: 'text/javascript' })), w = new Worker(url); let revoked = false;
      w.onmessage = () => { if (!revoked) { revoked = true; URL.revokeObjectURL(url); } fn(); }; w.postMessage(ms);
      return () => { w.terminate(); if (!revoked) URL.revokeObjectURL(url); };
    } catch { /* the page's timer */ }
  }
  const id = setInterval(fn, ms); return () => clearInterval(id);
}
