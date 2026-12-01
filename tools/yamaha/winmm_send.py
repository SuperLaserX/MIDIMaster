"""Send a long SysEx file to a MIDI out port through the Windows MME API in pieces (midiOutLongMsg per piece, a pause
between them): for messages a driver will not take in one buffer (the EX5 drum voices above about 9.5 KB: tools/yamaha
ex5 notes). A SysEx may be split across MME buffers: the device sees one continuous message.

  python -I tools/yamaha/winmm_send.py PORT FILE.syx [--chunk 4096] [--gap 0.05]
"""
import ctypes
import sys
import time
from ctypes import wintypes

winmm = ctypes.WinDLL('winmm')


class MIDIHDR(ctypes.Structure):
    _fields_ = [('lpData', ctypes.c_void_p), ('dwBufferLength', wintypes.DWORD), ('dwBytesRecorded', wintypes.DWORD),
                ('dwUser', ctypes.c_void_p), ('dwFlags', wintypes.DWORD), ('lpNext', ctypes.c_void_p),
                ('reserved', ctypes.c_void_p), ('dwOffset', wintypes.DWORD), ('dwReserved', ctypes.c_void_p * 8)]


class MIDIOUTCAPSW(ctypes.Structure):
    _fields_ = [('wMid', wintypes.WORD), ('wPid', wintypes.WORD), ('vDriverVersion', wintypes.UINT),
                ('szPname', wintypes.WCHAR * 32), ('wTechnology', wintypes.WORD), ('wVoices', wintypes.WORD),
                ('wNotes', wintypes.WORD), ('wChannelMask', wintypes.WORD), ('dwSupport', wintypes.DWORD)]


MHDR_DONE = 1


def find_port(name):
    for i in range(winmm.midiOutGetNumDevs()):
        caps = MIDIOUTCAPSW()
        winmm.midiOutGetDevCapsW(i, ctypes.byref(caps), ctypes.sizeof(caps))
        if caps.szPname.rsplit(' ', 1)[0] == name or caps.szPname == name:
            return i
    sys.exit(f'port {name!r} not found')


def send(port, data, chunk=4096, gap=0.05):
    h = wintypes.HANDLE()
    if winmm.midiOutOpen(ctypes.byref(h), port, 0, 0, 0):
        sys.exit('midiOutOpen failed (port in use?)')
    try:
        for k in range(0, len(data), chunk):
            piece = data[k:k + chunk]
            buf = ctypes.create_string_buffer(bytes(piece), len(piece))
            hdr = MIDIHDR(lpData=ctypes.cast(buf, ctypes.c_void_p), dwBufferLength=len(piece))
            winmm.midiOutPrepareHeader(h, ctypes.byref(hdr), ctypes.sizeof(hdr))
            winmm.midiOutLongMsg(h, ctypes.byref(hdr), ctypes.sizeof(hdr))
            while not hdr.dwFlags & MHDR_DONE:
                time.sleep(0.005)
            winmm.midiOutUnprepareHeader(h, ctypes.byref(hdr), ctypes.sizeof(hdr))
            time.sleep(gap)
    finally:
        winmm.midiOutClose(h)


if __name__ == '__main__':
    args = sys.argv[1:]
    chunk = int(args[args.index('--chunk') + 1]) if '--chunk' in args else 4096
    gap = float(args[args.index('--gap') + 1]) if '--gap' in args else 0.05
    send(find_port(args[0]), open(args[1], 'rb').read(), chunk, gap)
