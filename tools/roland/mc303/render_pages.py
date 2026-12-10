"""Render pages of a scanned PDF (the MC-303 owner's manual / service notes) to PNG images for reading and OCR.

  python -I tools/roland/mc303/render_pages.py re/roland/mc303/docs/mc303_om.pdf re/roland/mc303/docs/om 200 88-95,101

Pages are 1-based; files are p<NN>.png in the output folder. Needs pymupdf.
"""
import os
import sys

import pymupdf


def main():
    pdf, outdir, dpi = sys.argv[1], sys.argv[2], int(sys.argv[3])
    pages = None
    if len(sys.argv) > 4:
        pages = []
        for part in sys.argv[4].split(','):
            a, _, b = part.partition('-')
            pages += list(range(int(a), int(b or a) + 1))
    os.makedirs(outdir, exist_ok=True)
    doc = pymupdf.open(pdf)
    for i in range(doc.page_count):
        if pages and (i + 1) not in pages:
            continue
        doc[i].get_pixmap(dpi=dpi).save(os.path.join(outdir, 'p%02d.png' % (i + 1)))
    print(doc.page_count, 'pages in the file')


if __name__ == '__main__':
    main()
