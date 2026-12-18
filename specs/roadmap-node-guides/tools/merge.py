"""Merge validated work/<id>.out.json drafts into the repo's node guide files."""
import json
import os
import re
import sys

HERE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "work")
REPO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../frontend/src/features/roadmaps/data/nodeGuides")


def norm(s):
    return re.sub(r"^-+|-+$", "", re.sub(r"[^a-z0-9]+", "-", s.strip().lower()))


for rid in sys.argv[1:]:
    todo = json.load(open(os.path.join(HERE, f"{rid}.todo.json")))
    out = json.load(open(os.path.join(HERE, f"{rid}.out.json")))
    path = os.path.join(REPO, f"{rid}.json")
    guides = json.load(open(path))
    for node in todo["nodes"]:
        nid = node["id"]
        if nid not in out:
            continue
        for key in {nid, norm(nid), norm(node["title"])}:
            guides.pop(key, None)
        guides[nid] = {
            "description": out[nid]["description"].strip(),
            "resources": [
                {"kind": r["kind"], "title": r["title"].strip(), "url": r["url"]}
                for r in out[nid]["resources"]
            ],
        }
    with open(path, "w") as fh:
        json.dump(guides, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    filled = sum(1 for g in guides.values() if g["description"])
    print(f"{rid}: {filled} nodes with descriptions, {len(guides)} guide entries")
