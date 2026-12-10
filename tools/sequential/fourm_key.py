"""Fourm Key OS: decode the update SysEx (the keybed controller's program) and report what it is.

The update file is one SysEx message F0 01 3B 7C <packed> F7: after the 7C, plain 7-bit packing (8-byte groups, the
first byte carrying the high bits of the next seven, bit 0 first), no per-block framing (the Take 5 / Prophet-5 Rev4 /
Pro 3 updates pack the same way, from the byte after their family byte). The decoded bytes are a 7-byte update header,
then the flash image of an STM32G0 (Cortex-M0+): the vector table at 0x08000000 (SP 0x20002000, reset 0x080023AD).

Usage: python -I fourm_key.py <Fourm_Key.syx> [image.bin]
Read only on the input; writes only the flash image (loaded at 0x08000000) when image.bin is given.
"""
import math
import re
import struct
import sys


def decode_syx(d):
    assert d[0] == 0xF0 and d[1] == 0x01 and d[2] == 0x3B and d[-1] == 0xF7
    b = d[4:-1]
    out = bytearray()
    for g in range(0, len(b), 8):
        hi = b[g]
        for k in range(7):
            if g + 1 + k < len(b):
                out.append(b[g + 1 + k] | (((hi >> k) & 1) << 7))
    return bytes(out)


def entropy(b):
    if not b:
        return 0.0
    c = [0] * 256
    for x in b:
        c[x] += 1
    return -sum(n / len(b) * math.log2(n / len(b)) for n in c if n)


PERIPHERALS = {0x40013800: 'USART1', 0x40012400: 'ADC', 0x40012708: 'ADC common', 0x40012C00: 'TIM1', 0x40000400: 'TIM3',
               0x40002000: 'TIM14', 0x40014400: 'TIM16', 0x40014800: 'TIM17', 0x40020000: 'DMA1', 0x40020800: 'DMAMUX',
               0x40021000: 'RCC', 0x40021800: 'EXTI', 0x40022000: 'FLASH', 0x40007000: 'PWR', 0x50000000: 'GPIOA',
               0x50000400: 'GPIOB', 0x50000800: 'GPIOC', 0x50000C00: 'GPIOD', 0x45670123: 'FLASH key 1'}


def main():
    d = open(sys.argv[1], 'rb').read()
    u = decode_syx(d)
    img = u[7:]
    print('file', len(d), 'decoded', len(u), 'header', u[:7].hex(), 'image', len(img))
    vec = struct.unpack_from('<16I', img, 0)
    print('vectors', ' '.join(f'{v:#010x}' for v in vec))
    for o in range(0, len(img), 4096):
        print(f'  {0x08000000 + o:#010x} entropy {entropy(img[o:o + 4096]):.2f}')
    used = sorted({w for o in range(0, len(img) - 3, 4) for w in [struct.unpack_from('<I', img, o)[0]] if w in PERIPHERALS})
    print('peripherals in the literal pools:', ', '.join(f'{PERIPHERALS[w]} {w:#010x}' for w in used))
    for m in re.finditer(rb'[A-Za-z][\x20-\x7e]{11,}', img):
        if sum(c.isalpha() for c in m.group().decode()) > 8 and ' ' in m.group().decode():
            print(f'  text {0x08000000 + m.start():#010x} {m.group().decode()}')
    if len(sys.argv) > 2:
        open(sys.argv[2], 'wb').write(img)


if __name__ == '__main__':
    main()
