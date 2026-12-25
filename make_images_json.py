#!/usr/bin/env python3
"""使い方: python3 make_images_json.py /path/to/imp"""
import json, sys
from pathlib import Path

root = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
EXT = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif"}
cats = []
for d in sorted(p for p in root.iterdir() if p.is_dir() and not p.name.startswith(".")):
    images = sorted(f.name for f in d.iterdir() if f.suffix.lower() in EXT)
    if not images:
        continue
    title = d / "title.txt"  # 任意: お題の表示名
    name = title.read_text(encoding="utf-8-sig").strip() if title.exists() else ""
    cats.append({"folder": d.name, "name": name or d.name, "images": images})
tmp = root / "images.json.tmp"
tmp.write_text(json.dumps({"categories": cats}, ensure_ascii=False, indent=2), encoding="utf-8")
tmp.replace(root / "images.json")
print(f"{len(cats)}題材 / {sum(len(c['images']) for c in cats)}枚")
