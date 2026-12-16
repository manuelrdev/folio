#!/usr/bin/env python3
"""Writes a small test library (EPUBs, PDF, CBZ, audiobook) for the reader E2E run.
Usage: make-test-library.py <folder>. The audiobook needs ffmpeg (skipped without it)."""
import os, shutil, struct, subprocess, sys, zipfile, zlib

out = sys.argv[1]
os.makedirs(out, exist_ok=True)

def png(w, h, rgb):
    raw = b"".join(b"\x00" + bytes(rgb) * w for _ in range(h))
    ch = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(raw)) + ch(b"IEND", b"")

def epub(path, uid, title, chapters, css="", cover=False):
    with zipfile.ZipFile(path, "w") as z:
        z.writestr(zipfile.ZipInfo("mimetype"), "application/epub+zip", compress_type=zipfile.ZIP_STORED)
        z.writestr("META-INF/container.xml", '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        items = "".join(f'<item id="c{i}" href="c{i}.xhtml" media-type="application/xhtml+xml"/>' for i in range(len(chapters)))
        spine = ('<itemref idref="cover"/>' if cover else "") + "".join(f'<itemref idref="c{i}"/>' for i in range(len(chapters)))
        extra = '<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/><item id="cover-img" href="cover.png" media-type="image/png"/>' if cover else ""
        z.writestr("content.opf", f'<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">{uid}</dc:identifier><dc:title>{title}</dc:title><dc:creator>E2E Author</dc:creator><dc:language>en</dc:language></metadata><manifest>{extra}{items}<item id="css" href="style.css" media-type="text/css"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/></manifest><spine toc="ncx">{spine}</spine></package>')
        z.writestr("toc.ncx", '<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><navMap>' + "".join(f'<navPoint id="n{i}" playOrder="{i+1}"><navLabel><text>Chapter {i+1}</text></navLabel><content src="c{i}.xhtml"/></navPoint>' for i in range(len(chapters))) + "</navMap></ncx>")
        z.writestr("style.css", css)
        if cover:
            z.writestr("cover.png", png(600, 900, (180, 120, 60)))
            z.writestr("cover.xhtml", '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Cover</title></head><body><div><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="100%" height="100%" viewBox="0 0 600 900" preserveAspectRatio="xMidYMid meet"><image width="600" height="900" xlink:href="cover.png"/></svg></div></body></html>')
        for i, body in enumerate(chapters):
            z.writestr(f"c{i}.xhtml", f'<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Ch {i+1}</title><link href="style.css" rel="stylesheet" type="text/css"/></head><body class="calibre">{body}</body></html>')

para = lambda n, i: f'<p class="calibre2">Paragraph {i} of chapter {n}. The quick brown fox jumps over the lazy dog, so the reader has plenty of text to paginate.</p>'
chapters = [f"<h1>Chapter {n}</h1>" + "".join(para(n, i) for i in range(40)) for n in range(1, 4)]
epub(f"{out}/Plain Book – spaces & ünïcode.epub", "e2e-plain", "E2E Plain Book", chapters)
epub(f"{out}/Calibre Novel.epub", "e2e-calibre", "E2E Calibre Novel", chapters,
     css=".calibre { color: #000; background-color: #fff; } p.calibre2 { color: black; }", cover=True)

# PDF, 3 text pages
objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R 5 0 R 7 0 R] /Count 3 >>"]
for i in range(3):
    content = f"BT /F1 28 Tf 72 700 Td (E2E PDF page {i+1}) Tj ET"
    objs.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {4+i*2} 0 R /Resources << /Font << /F1 9 0 R >> >> >>")
    objs.append(f"<< /Length {len(content)} >>\nstream\n{content}\nendstream")
objs.append("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
pdf, offs = b"%PDF-1.4\n", []
for i, o in enumerate(objs):
    offs.append(len(pdf)); pdf += f"{i+1} 0 obj\n{o}\nendobj\n".encode()
x = len(pdf)
pdf += f"xref\n0 {len(objs)+1}\n0000000000 65535 f \n".encode() + b"".join(f"{o:010d} 00000 n \n".encode() for o in offs)
pdf += f"trailer << /Size {len(objs)+1} /Root 1 0 R >>\nstartxref\n{x}\n%%EOF\n".encode()
open(f"{out}/E2E PDF (spaces).pdf", "wb").write(pdf)

with zipfile.ZipFile(f"{out}/E2E Manga Vol 1.cbz", "w") as z:
    for i, c in enumerate([(200, 60, 60), (60, 160, 90), (60, 90, 200), (200, 170, 40)]):
        z.writestr(f"{i+1:03d}.png", png(600, 900, c))

if shutil.which("ffmpeg"):
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=330:duration=20",
                    "-c:a", "aac", "-b:a", "64k", "-f", "mp4", f"{out}/E2E Audiobook.m4b"], check=True)
print("test library:", sorted(os.listdir(out)))

probe = os.path.join(os.path.dirname(out.rstrip("/")), "folio-probe")
if shutil.which("ffmpeg"):
    os.makedirs(probe, exist_ok=True)
    for ext, codec in [("m4b", ["-c:a", "aac", "-f", "mp4"]), ("mp3", ["-c:a", "libmp3lame"]), ("ogg", ["-c:a", "libvorbis"])]:
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=330:duration=5", *codec, f"{probe}/probe.{ext}"], check=True)
