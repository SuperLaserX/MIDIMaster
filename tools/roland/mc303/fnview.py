"""Print one function of the MC-303 OS listing (re/roland/mc303/prog103.lst), optionally only the interesting lines
(compares, constants, field reads / writes, calls), to read the OS's checks of each RAM structure faster.

  python -I tools/roland/mc303/fnview.py F96401 [--brief] [--max 400]
"""
import re
import sys

LST = 're/roland/mc303/prog103.lst'
KEEP = re.compile(r'^L|CMP|CBNE|CWBNE|CALLP|CALL |MOV     A, #|MOVW    A, #|MOVN|MOVL    A, #|@RL3\+|@RW4\+|@RW1\+|MULU|RETP|RET$|ADDW    A, #|D:0x')
DROP = re.compile(r'MOV     A, #0xB8$|MOVW    RW1, A$|MOVL    RL3, A$|EXTW$|ADDL    A, RL3$|MOVW    A, RW1$|MOVL    A, RL3$|ADDW    A, RW1$')


def main():
    start = sys.argv[1].upper()
    brief = '--brief' in sys.argv
    mx = int(sys.argv[sys.argv.index('--max') + 1]) if '--max' in sys.argv else 400
    out, on = [], False
    for line in open(LST, encoding='latin-1'):
        line = line.rstrip('\n')
        if line.startswith('L' + start + ':'):
            on = True
        elif on and line.startswith('L') and '; fn' in line:
            break
        if on and line.strip():
            if not brief or (KEEP.search(line) and not DROP.search(line)):
                out.append(line)
    print('\n'.join(out[:mx]))


if __name__ == '__main__':
    main()
