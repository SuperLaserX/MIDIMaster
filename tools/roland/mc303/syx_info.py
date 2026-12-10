"""List the DT1 messages of MC-303 .syx files: address, data length, first data bytes.

  python -I tools/roland/mc303/syx_info.py re/roland/mc303/backup/<name>/seq_song.syx [--all] [--data N]
"""
import sys


def split_syx(blob):
    out, cur = [], None
    for b in blob:
        if b == 0xF0:
            cur = [b]
        elif cur is not None:
            cur.append(b)
            if b == 0xF7:
                out.append(cur)
                cur = None
    return out


def main():
    args = sys.argv[1:]
    show_all = '--all' in args
    n = 24
    if '--data' in args:
        n = int(args[args.index('--data') + 1])
        del args[args.index('--data'):args.index('--data') + 2]
    args = [a for a in args if a != '--all']
    for path in args:
        msgs = split_syx(open(path, 'rb').read())
        print('==', path, len(msgs), 'messages')
        for i, m in enumerate(msgs):
            if not show_all and 6 <= i < len(msgs) - 3:
                if i == 6:
                    print('   ...')
                continue
            addr = ' '.join('%02X' % x for x in m[6:10])
            data = m[10:-2]
            print('%4d %s len %3d: %s' % (i, addr, len(data), ' '.join('%02X' % x for x in data[:n])))


if __name__ == '__main__':
    main()
