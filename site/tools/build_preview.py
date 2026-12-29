#!/usr/bin/env python3
"""Render site/gas (Apps Script templates) into a static site/preview/index.html for local review.

    python3 site/tools/build_preview.py            # mock data, download disabled
    python3 site/tools/build_preview.py --youtube <ID>

Mirrors Code.gs: include('X') -> X.html contents, dataJson -> mock page data (uses release/release.json if present).
"""
import argparse, json, pathlib, re

ROOT = pathlib.Path(__file__).resolve().parents[2]
GAS = ROOT / "site" / "gas"
OUT = ROOT / "site" / "preview" / "index.html"

ap = argparse.ArgumentParser()
ap.add_argument("--youtube", default="")
ap.add_argument("--url", default="", help="override download URL for testing")
ap.add_argument("--shot", default="", help="write an extra static (no-animation) copy for headless screenshots")
args = ap.parse_args()

rel = {"version": "2.8.1", "sha256": "", "size_bytes": 39589337, "file": "ChronoVault-Portable-v2.8.1-win-x64.zip", "built_at": "2026-12-28"}
rj = ROOT / "release" / "release.json"
if rj.exists():
    rel.update(json.loads(rj.read_text()))

data = {
    "release": {
        "version": rel["version"],
        "released": rel["built_at"][:10],
        "platform": "Windows 10/11 · x64",
        "sha256": rel["sha256"],
        "sizeBytes": rel["size_bytes"],
        "fileName": rel["file"],
        "url": args.url,
    },
    "film": {"youtubeId": args.youtube, "driveId": "" if args.youtube else "1nFxOwXr-qDaXXWrwp3UlH9A-vM944iHU"},
    "screenshots": {},
}

html = (GAS / "Index.html").read_text()
html = re.sub(r"<\?!=\s*include\('(\w+)'\)\s*\?>", lambda m: (GAS / f"{m.group(1)}.html").read_text(), html)
html = html.replace("<?!= dataJson ?>", json.dumps(data).replace("<", "\\u003c"))
leftover = re.findall(r"<\?.*?\?>", html)
if leftover:
    raise SystemExit(f"Unrendered scriptlets: {leftover}")
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(html)
print(f"OK -> {OUT.relative_to(ROOT)} ({len(html)//1024} KB)")
if args.shot:
    still = "<style>*{transition:none!important;animation:none!important}.reveal,.ph{opacity:1!important}.reveal{transform:none!important}</style></head>"
    pathlib.Path(args.shot).write_text(html.replace("</head>", still, 1))
    print(f"OK -> {args.shot} (static)")
