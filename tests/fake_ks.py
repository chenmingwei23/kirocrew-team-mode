#!/usr/bin/env python3
"""A stand-in for the Kiro Space `ks` command, for tests only: documents are files under
$FAKE_KS_DIR. Supports what pipe_kirospace calls: mkdir -p, tee [-a] [--type T],
cat, ls --json, config, watch --json (prints one sync event and exits), and put --folder
--json (files.py)."""
import hashlib
import json
import os
import sys
from pathlib import Path

ROOT = Path(os.environ["FAKE_KS_DIR"])
ROOT.mkdir(parents=True, exist_ok=True)
INDEX = ROOT / "index.json"


def index():
    return json.loads(INDEX.read_text()) if INDEX.exists() else {}


def doc_file(ref):
    idx = index()
    art = ref if ref.startswith("art_") else idx.get(ref)
    return (ROOT / f"{art}.txt") if art else None, art


args = sys.argv[1:]
cmd = args[0]
if cmd == "whoami":
    print(os.environ.get("FAKE_KS_USER", "tester"))
    sys.exit(0)
if cmd in ("mkdir", "config"):
    print("web=https://space.example") if cmd == "config" else None
    sys.exit(0)
if cmd == "watch":
    print(json.dumps({"event": "sync", "bytes": 0}))
    sys.exit(0)
if cmd == "ls":
    folder = args[-1].rstrip("/")
    for name, art in index().items():
        if name.rsplit("/", 1)[0] == folder:
            print(json.dumps({"name": name.rsplit("/", 1)[1], "id": art}))
    sys.exit(0)
if cmd == "cat":
    f, _ = doc_file(args[1])
    if f is None or not f.exists():
        sys.exit(3)
    sys.stdout.write(f.read_text())
    sys.exit(0)
if cmd == "put":  # ks put <file> --folder F --json: a binary artifact, printed as JSON
    src = Path(args[1])
    folder = args[args.index("--folder") + 1]
    art = "art_" + hashlib.sha256(f"{folder}/{src.name}:{src.read_bytes()!r}".encode()).hexdigest()[:32]
    (ROOT / f"{art}.bin").write_bytes(src.read_bytes())
    idx = index()
    idx[f"{folder}/{src.name}"] = art
    INDEX.write_text(json.dumps(idx))
    kind = "text/markdown" if src.suffix == ".md" else "application/octet-stream"
    print(json.dumps({"artifactId": art, "title": src.name, "contentType": kind,
                      "sizeBytes": src.stat().st_size, "visibility": "PRIVATE",
                      "content": {"url": "https://signed.example/x?Signature=zzz"}}))
    sys.exit(0)
if cmd == "tee":
    path = args[-1]
    data = sys.stdin.read()
    f, art = doc_file(path)
    if "-a" in args:
        if f is None:
            sys.exit(3)
        with open(f, "a") as fh:
            fh.write(data)
        sys.exit(0)
    if art is None:
        art = "art_" + hashlib.sha256(path.encode()).hexdigest()[:32]
        idx = index()
        idx[path] = art
        INDEX.write_text(json.dumps(idx))
        f = ROOT / f"{art}.txt"
    f.write_text(data)
    sys.exit(0)
sys.exit(2)
