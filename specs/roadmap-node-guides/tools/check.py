"""Validate a roadmap guide draft.

Usage: python3 check.py <roadmapId> [--urls]
Reads work/<roadmapId>.todo.json and work/<roadmapId>.out.json.
--urls also checks every link resolves (HTTP 200 after redirects).
"""
import concurrent.futures
import json
import os
import re
import subprocess
import sys
from collections import Counter

HERE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "work")
rid = sys.argv[1]
check_urls = "--urls" in sys.argv
todo = json.load(open(os.path.join(HERE, f"{rid}.todo.json")))
out = json.load(open(os.path.join(HERE, f"{rid}.out.json")))

KINDS = {"official", "docs", "article", "video", "course"}
TEMPLATES = [
    r"belongs to the .{2,80} area\.",
    r"is a key part of",
    r"under the hood",
    r"foundational pillar",
    r"^In [^,]{3,60} work,",
    r"^Within [^,]{3,60},",
    r"plays a (crucial|vital|key) role",
    r"essential (skill|concept) for",
]
problems = []
ids = [n["id"] for n in todo["nodes"]]
missing = [i for i in ids if i not in out]
extra = [k for k in out if k not in ids]
if missing:
    problems.append(f"missing {len(missing)} ids, e.g. {missing[:5]}")
if extra:
    problems.append(f"unknown ids: {extra[:5]}")

descs = Counter()
url_use = Counter()
for nid, g in out.items():
    d = (g.get("description") or "").strip()
    descs[d] += 1
    if not (120 <= len(d) <= 520):
        problems.append(f"{nid}: description length {len(d)} (want 120-520)")
    for t in TEMPLATES:
        if re.search(t, d, re.I):
            problems.append(f"{nid}: template phrase /{t}/")
    res = g.get("resources") or []
    if not 1 <= len(res) <= 3:
        problems.append(f"{nid}: {len(res)} resources (want 1-3)")
    seen = set()
    for r in res:
        if r.get("kind") not in KINDS:
            problems.append(f"{nid}: bad kind {r.get('kind')}")
        if not r.get("title", "").strip():
            problems.append(f"{nid}: empty resource title")
        u = r.get("url", "")
        if not re.match(r"^https://\S+$", u):
            problems.append(f"{nid}: bad url {u}")
        if u in seen:
            problems.append(f"{nid}: duplicate url {u}")
        seen.add(u)
        url_use[u] += 1
for d, c in descs.items():
    if c > 1:
        problems.append(f"description repeated {c}x: {d[:60]}...")
for u, c in url_use.items():
    if c > 6:
        problems.append(f"url used on {c} nodes (max 6): {u}")


def status(u):
    try:
        r = subprocess.run(
            ["curl", "-s", "-o", "/dev/null", "-L", "--max-time", "15", "-A",
             "Mozilla/5.0 (Macintosh) roadmap-link-check", "-w", "%{http_code}", u],
            capture_output=True, text=True, timeout=25)
        return u, r.stdout.strip()
    except Exception:
        return u, "ERR"


if check_urls:
    with concurrent.futures.ThreadPoolExecutor(16) as ex:
        for u, code in ex.map(status, list(url_use)):
            if code != "200":
                problems.append(f"url {code}: {u}")

print(f"{rid}: {len(out)}/{len(ids)} nodes, {len(url_use)} distinct urls, {len(problems)} problems")
for p in problems[:80]:
    print(" -", p)
sys.exit(1 if problems else 0)
