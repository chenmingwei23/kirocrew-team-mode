#!/usr/bin/env python3
"""A stand-in for ``kiro-files``, tests only. One world under $FAKE_KF_DIR shared by every
user; $FAKE_KF_USER is who runs the command. What croom.py calls: whoami --json, mkdir -p,
tee <path> (new or replace), stat <path>, cat <id>, ls --json <path|fol_id|/.shared>,
comment <doc> --json, comment <doc> -m - [--reply id], put <file> --folder <f> --json,
share <path> <user> --role R (a person's command; tests run it as the owner), share ls --json."""
import json
import os
import secrets
import sys
import time
from pathlib import Path

W = Path(os.environ["FAKE_KF_DIR"])
W.mkdir(parents=True, exist_ok=True)
DB = W / "db.json"
me = os.environ.get("FAKE_KF_USER", "tester")


def load():
    return json.loads(DB.read_text()) if DB.exists() else {"folders": {}, "docs": {}, "comments": {}, "n": 0}


def save(db):
    DB.write_text(json.dumps(db))


def out(o):
    print(json.dumps(o))


def folder_of_path(db, path):
    for fid, f in db["folders"].items():
        if f["path"] == path or fid == path:
            return fid
    return None


def doc_of(db, ref):
    if ref in db["docs"]:
        return ref
    for aid, d in db["docs"].items():
        if d["path"] == ref:
            return aid
    return None


def can_read(db, aid):
    d = db["docs"][aid]
    f = db["folders"].get(d["folder"])
    return d["owner"] == me or (f and me in f["shared"])


args = sys.argv[1:]
cmd = args[0]
db = load()
stdin = sys.stdin.read() if not sys.stdin.isatty() else ""
if cmd == "whoami":
    out({"displayName": me}) if "--json" in args else print(me)
elif cmd == "mkdir":
    path = args[-1]
    if folder_of_path(db, path) is None:
        db["folders"]["fol_" + secrets.token_hex(16)] = {"path": path, "owner": me, "shared": {}}
        save(db)
elif cmd == "tee":
    path = args[-1]
    aid = doc_of(db, path)
    if aid is None:
        folder = folder_of_path(db, path.rsplit("/", 1)[0])
        aid = "art_" + secrets.token_hex(16)
        db["docs"][aid] = {"path": path, "owner": me, "folder": folder, "text": stdin}
    else:
        if not can_read(db, aid):
            sys.exit("kiro-files tee: permission denied")
        db["docs"][aid]["text"] = stdin
    save(db)
    print(f"kiro-files tee: {path}: https://app.kiro.dev/files/artifact/{aid}", file=sys.stderr)
elif cmd == "stat":
    aid = doc_of(db, args[-1])
    if aid is None:
        sys.exit(f"kiro-files stat: {args[-1]}: No such file or directory")
    print(f"  File: {db['docs'][aid]['path']}\n    Id: {aid}")
elif cmd == "cat":
    aid = doc_of(db, args[-1])
    if aid is None or not can_read(db, aid):
        print(f"kiro-files cat: {args[-1]}: No such file or directory", file=sys.stderr)
        sys.exit(3)
    sys.stdout.write(db["docs"][aid]["text"])
elif cmd == "ls":
    path = args[-1]
    if path == "/.shared":
        for fid, f in db["folders"].items():
            if me in f["shared"]:
                out({"path": f"/.shared/{f['path'].rsplit('/', 1)[1]}", "name": f["path"].rsplit("/", 1)[1],
                     "type": "folder", "id": fid, "owner": f["owner"], "role": f["shared"][me]})
    else:
        fid = folder_of_path(db, path)
        if fid is None:
            sys.exit(f"kiro-files ls: {path}: No such file or directory")
        for aid, d in db["docs"].items():
            if d["folder"] == fid and can_read(db, aid):
                out({"path": d["path"], "name": d["path"].rsplit("/", 1)[1], "type": "file", "id": aid})
elif cmd == "comment":
    aid = doc_of(db, args[1])
    if aid is None or not can_read(db, aid):
        print(f"kiro-files comment: {args[1]}: No such file or directory", file=sys.stderr)
        sys.exit(3)
    if "--json" in args:
        for c in db["comments"].get(aid, []):
            out(c)
    else:
        db["n"] += 1
        cid = f"cmt_2026-12-26T00:00:{db['n']:02d}.000Z_{secrets.token_hex(4)}"
        c = {"artifactId": aid, "commentId": cid, "author": {"displayName": me},
             "createdAt": time.strftime("%Y-%m-%dT%H:%M:", time.gmtime()) + f"{db['n'] % 60:02d}.{db['n']:03d}Z",
             "body": stdin.rstrip("\n"), "status": "open"}
        if "--reply" in args:
            c["parentId"] = args[args.index("--reply") + 1]
        db["comments"].setdefault(aid, []).append(c)
        save(db)
        print(f"/{aid}: {cid}")
elif cmd == "put":
    local = Path(args[1])
    folder = args[args.index("--folder") + 1]
    fid = folder_of_path(db, folder) or (folder if folder in db["folders"] else None)
    f = db["folders"].get(fid)
    if f is None or (f["owner"] != me and f["shared"].get(me) != "editor"):
        sys.exit("kiro-files put: permission denied")
    aid = "art_" + secrets.token_hex(16)
    db["docs"][aid] = {"path": f"{f['path']}/{local.name}", "owner": me, "folder": fid, "text": local.read_text()}
    save(db)
    out({"artifactId": aid, "sizeBytes": local.stat().st_size, "contentType": "text/markdown",
         "url": f"https://app.kiro.dev/files/artifact/{aid}"})
elif cmd == "share":
    if args[1] == "ls":
        fid = folder_of_path(db, args[-1])
        entries = [{"alias": u, "role": r} for u, r in (db["folders"].get(fid, {}).get("shared") or {}).items()]
        out({"path": args[-1], "entries": entries, "effective": []})
    else:
        fid = folder_of_path(db, args[1])
        db["folders"][fid]["shared"][args[2]] = args[args.index("--role") + 1]
        save(db)
else:
    sys.exit(f"fake kiro-files: {cmd} not faked")
