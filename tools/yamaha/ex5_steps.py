"""Step-by-step live checks on an EX5 with probes between the steps (stage 8: what stalls the EX5 after a STORE).

  python -I tools/yamaha/ex5_steps.py PLAN.json LOG.json [--port KS4]

PLAN: a list of steps, each
  {"label": "...",
   "send": [[bytes], ...],          messages, sent `gap` ms apart (start to start; default 300)
   "gap": 300, "wait": 1.0,         seconds after the last message
   "gaps_ms": [...],                or each message's own time to the next (the editor's, start to start)
   "checks": [                      run in order after the wait
     {"read": [ah, am, al], "expect": "FILE.syx" | null, "name": "..."},   a 5B block read back (requests only),
                                    compared with the file's data and / or its name (characters 0-11)
     {"takes": 20},                 does the EX5 take writes? A parameter change of voice name character 11
                                    (40 00 0A) to "Z", the voice edit buffer read back; the same change sent again
                                    every 2 s until it lands or the patience (s) runs out; then set back. Valid on
                                    the Voice play page only (Voice mode).
     {"identity": true},            the identity reply (the receiver itself answers it)
     {"poll": [ah, am, al], "until": "NAME", "for": 20}]}   requests of one block until its name is NAME: the
                                    time of every reply (how long a store keeps the unit busy)
Requests are answered by the receiver itself; parameter changes, bulks and remote keys go through the application
task. A failed "takes" probe stops the run at once: nothing more is sent (no remote keys to a unit that does not
answer: queued keys would act later). The log gives every step with its times (seconds from the start).
"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ex5live as X  # noqa: E402

T0 = time.time()


def now():
    return round(time.time() - T0, 2)


def name_of(u):
    return ''.join(chr(c & 0x7F) if 32 <= (c & 0x7F) < 127 else '.' for c in u[:12])


def read_block(mi, mo, addr):
    m = X.read_voice(mi, mo, tuple(addr))
    return X.unpack(bytes(m[9:-2])) if m else None


def file_data(path):
    m = open(path, 'rb').read()
    return X.unpack(m[9:-2])


def probe_takes(mi, mo, patience, log):
    """True when a parameter change lands (and is set back)."""
    u = read_block(mi, mo, (0x40, 0, 0))
    if u is None:
        log({'probe': 'takes', 'result': 'no reply to the edit buffer request'})
        return False
    orig = u[10]
    val = ord('Z') if orig != ord('Z') else ord('Y')
    t = time.time()
    landed = None
    while True:
        mo.send_message(X.pchange(0x5B, (0x40, 0, 0x0A), val, 2))
        time.sleep(0.2)
        v = read_block(mi, mo, (0x40, 0, 0))
        if v is not None and v[10] == val:
            landed = round(time.time() - t, 2)
            break
        if time.time() - t > patience:
            break
        time.sleep(1.8)
    if landed is None:
        log({'probe': 'takes', 'result': f'NOT TAKEN within {patience} s'})
        return False
    mo.send_message(X.pchange(0x5B, (0x40, 0, 0x0A), orig, 2))
    time.sleep(0.2)
    w = read_block(mi, mo, (0x40, 0, 0))
    back = w is not None and w[10] == orig
    log({'probe': 'takes', 'result': 'taken', 'after_s': landed, 'set_back': back})
    return back


def main():
    args = sys.argv[1:]
    plan = json.load(open(args[0]))
    out = args[1]
    events = []

    def log(e):
        e = {'t': now(), **e}
        events.append(e)
        print(json.dumps(e)[:300], flush=True)
        with open(out, 'w') as f:
            json.dump(events, f, indent=0)

    X.RQUIET = max(X.RQUIET, 0.6)  # a drum voice arrives in 1 KB pieces about 0.33 s apart
    mi, mo = X.open_ports()
    ok = True
    for s in plan:
        while mi.get_message():
            pass
        msgs = s.get('send', [])
        gap = s.get('gap', 300) / 1000
        log({'step': s['label'], 'sending': len(msgs)})
        gaps = s.get('gaps_ms')  # the editor's own times (start to start), else `gap` or the DIN time + 0.3 s
        heard = []  # what the EX5 sends meanwhile (it sends the bank select and program change of a stored voice)

        def listen(until):
            while True:
                r = mi.get_message()
                if r:
                    heard.append([now(), X.hx(r[0], 12)])
                    continue
                if time.time() >= until:
                    return
                time.sleep(0.002)

        due = time.time()
        for i, m in enumerate(msgs):
            listen(due)
            st = time.time()
            mo.send_message(list(m))
            due = st + (gaps[i] / 1000 if gaps else max(gap, len(m) / 3125 * 1.05 + (0.3 if len(m) > 100 else 0)))
        listen(max(due, time.time()) + s.get('wait', 0))
        if heard:
            log({'heard': heard})
        for c in s.get('checks', []):
            if 'read' in c:
                u = read_block(mi, mo, c['read'])
                e = {'check': 'read', 'addr': c['read']}
                if u is None:
                    e['result'] = 'NO REPLY'
                else:
                    e['name'] = name_of(u)
                    e['len'] = len(u)
                    if c.get('expect'):
                        x = file_data(c['expect'])
                        diff = [i for i in range(min(len(x), len(u))) if x[i] != u[i]]
                        e['equal'] = not diff and len(x) == len(u)
                        e['diff'] = diff[:20]
                        e['difflen'] = len(diff)
                    if c.get('name'):
                        e['name_ok'] = e['name'].rstrip() == c['name']
                    if c.get('save'):
                        e['data'] = list(u)
                log(e)
            elif 'takes' in c:
                if not probe_takes(mi, mo, c['takes'], log):
                    ok = False
                    break
            elif 'poll' in c:
                t = time.time()
                seen = []
                while time.time() - t < c.get('for', 20):
                    t1 = time.time()
                    got, _ = X.exchange(mi, mo, [X.request(0x5B, *c['poll'])], quiet=0.15, first=10)
                    r = [g for g in got if len(g) > 11 and g[3] == 0x5B and tuple(g[6:9]) == tuple(c['poll'])]
                    nm = name_of(X.unpack(bytes(r[0][9:-2]))) if r else None
                    seen.append([round(t1 - t, 2), round(time.time() - t1, 2), nm] + ([] if r else [X.hx(g, 12) for g in got]))
                    if nm and nm.rstrip() == c['until']:
                        break
                    time.sleep(0.1)
                log({'check': 'poll', 'addr': c['poll'], 'replies': seen})
            elif c.get('identity'):
                got, _ = X.exchange(mi, mo, [[0xF0, 0x7E, 0x7F, 0x06, 0x01, 0xF7]], quiet=0.2, first=1.5)
                log({'check': 'identity', 'reply': X.hx(got[0]) if got else None})
        if not ok:
            log({'stop': 'the EX5 takes no writes: nothing more is sent'})
            break
    mi.close_port()
    mo.close_port()
    sys.exit(0 if ok else 2)


if __name__ == '__main__':
    main()
