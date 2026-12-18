"""Write work/<roadmapId>.todo.json: the nodes of a roadmap that still lack a real guide.

Usage:
  python3 make_todo.py <roadmapId> [<roadmapId> ...]
  python3 make_todo.py --list      # every roadmap with missing guides, most missing first
"""
import json
import os
import re
import sys

TOOLS = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(os.path.dirname(TOOLS), "work")
DATA = os.path.join(TOOLS, "../../../frontend/src/features/roadmaps/data")
GUIDES = os.path.join(DATA, "nodeGuides")

concepts = json.load(open(os.path.join(DATA, "roadmapConceptIndex.json")))
catalog_src = open(os.path.join(DATA, "roadmapCatalog.ts")).read()


def norm(value):
    return re.sub(r"^-+|-+$", "", re.sub(r"[^a-z0-9]+", "-", value.strip().lower()))


def missing_nodes(rid):
    path = os.path.join(GUIDES, f"{rid}.json")
    guides = json.load(open(path)) if os.path.exists(path) else {}
    nodes = []
    for nid, title, section in concepts[rid]:
        existing = guides.get(nid) or guides.get(norm(nid)) or guides.get(norm(title))
        if existing and existing.get("description", "").strip():
            continue
        nodes.append({"id": nid, "title": title, "section": section})
    return nodes


def title_of(rid):
    match = re.search(r'id: "%s", title: "([^"]+)"' % re.escape(rid), catalog_src)
    return match.group(1) if match else rid


if sys.argv[1:] == ["--list"]:
    rows = [(rid, len(missing_nodes(rid)), len(concepts[rid])) for rid in concepts]
    for rid, missing, total in sorted(rows, key=lambda row: -row[1]):
        if missing:
            print(f"{rid:45} {missing:4} / {total} missing")
    sys.exit(0)

os.makedirs(WORK, exist_ok=True)
for rid in sys.argv[1:]:
    if rid not in concepts:
        sys.exit(f"unknown roadmap id: {rid}")
    todo = {"roadmapId": rid, "roadmapTitle": title_of(rid), "nodes": missing_nodes(rid)}
    with open(os.path.join(WORK, f"{rid}.todo.json"), "w") as fh:
        json.dump(todo, fh, indent=1, ensure_ascii=False)
    print(f"{rid}: {len(todo['nodes'])} nodes to write -> work/{rid}.todo.json")
