#!/usr/bin/env python3
"""Asserts on the diagnostics the E2E script logged (see src/lib/e2e.ts)."""
import json, re, sys

diags, errors = {}, []
for line in open(sys.argv[1], encoding="utf-8", errors="replace"):
    if line.startswith("[folio:e2e] {"):
        d = json.loads(line.split("] ", 1)[1]); diags[d["label"]] = d
    elif "failed:" in line or line.startswith("[folio:error]"):
        errors.append(line.strip())

def check(label, ok, why):
    d = diags.get(label)
    status = "MISSING" if d is None else ("ok" if ok(d) else "FAIL")
    print(f"{status:8} {label:22} {why}")
    return status == "ok"

text_frame = lambda d: any(int(re.search(r"text=(-?\d+)", f).group(1)) > 100 for f in d["iframes"])
results = [
    check("epub", text_frame, "EPUB page iframe holds text"),
    check("epub-calibre-cover", lambda d: bool(d["iframes"]), "Calibre EPUB opens on its cover"),
    check("epub-calibre-text", text_frame, "Calibre EPUB chapter text after one page turn"),
    check("pdf", lambda d: sum(1 for c in d["canvases"] if not c.startswith("0x0")) >= 1, "PDF pages drawn to canvases"),
    check("cbz", lambda d: any("loaded=true" in i for i in d["images"]), "manga page image loaded"),
    check("pdf-eye-comfort", lambda d: d.get("readerHost", "").endswith("transform=none"), "PDF with Eye Comfort on"),
]
if "audio" in diags or any("m4b" in e for e in errors):
    results.append(check("audio", lambda d: "err=-" in d.get("audio", "") and "ready=" in d["audio"] and int(re.search(r"ready=(\d)", d["audio"]).group(1)) >= 2, "audiobook loaded, no media error"))
if "library" in diags:
    results.append(check("library", lambda d: bool(d["canvases"]), "galaxy backdrop running in the library"))
for d in diags.values():
    if d["label"] not in ("audio",) and not d["label"].startswith("library") and any(c.startswith(("1440x", "1280x")) for c in d["canvases"]):
        print(f"FAIL     {d['label']:22} backdrop canvas still mounted behind a reader"); results.append(False)
for e in errors:
    print("ERROR   ", e[:300])
sys.exit(0 if all(results) and not errors else 1)
