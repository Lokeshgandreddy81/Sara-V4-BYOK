"""
tools/check_release_gates.py

Read-only release-gate verifier for Chapter Engine V2 production cutover.
Reports automated engineering gates vs. external human/hardware gates defined
in docs/chapters/SPEC.md and reports/phase-9.md.

Exit codes:
  0: All automated AND external cutover gates satisfied.
  1: One or more automated engineering gates failed.
  2: All automated engineering gates pass; external human/hardware gates remain open.
"""

from __future__ import annotations

import argparse
import json
import platform
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Tuple

REPO_ROOT = Path(__file__).resolve().parent.parent


def _count_json_labels(directory: Path) -> int:
    if not directory.exists():
        return 0
    return sum(1 for p in directory.rglob("*.json") if p.is_file())


def _count_jsonl_lines(path: Path) -> int:
    if not path.exists() or not path.is_file():
        return 0
    with open(path, "r", encoding="utf-8") as f:
        return sum(1 for line in f if line.strip())


def _check_dockerfile_defaults(dockerfile: Path) -> Tuple[bool, str]:
    if not dockerfile.exists():
        return False, "Dockerfile not found"
    text = dockerfile.read_text(encoding="utf-8")
    has_disabled = "ENV CHAPTER_ENGINE_V2_ENABLED=false" in text
    has_zero_pct = "ENV CHAPTER_ENGINE_V2_ROLLOUT_PCT=0" in text
    if has_disabled and has_zero_pct:
        return True, "Dockerfile defaults V2 disabled at 0% rollout"
    return False, "Dockerfile does not match safe Phase 9 defaults (ENABLED=false, ROLLOUT_PCT=0)"


def _check_eval_frozen() -> Tuple[bool, str]:
    script = REPO_ROOT / "scripts" / "check-eval-frozen.sh"
    if not script.exists():
        return False, "scripts/check-eval-frozen.sh missing"
    proc = subprocess.run(["bash", str(script)], cwd=str(REPO_ROOT), capture_output=True, text=True)
    if proc.returncode == 0:
        return True, "All protected eval checksums verified"
    return False, (proc.stderr or proc.stdout).strip() or "Eval freeze check failed"


def _check_rollout_config() -> Tuple[bool, str]:
    cfg_path = REPO_ROOT / "chapter_engine" / "config" / "rollout.json"
    if not cfg_path.exists():
        return False, "chapter_engine/config/rollout.json missing"
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    if cfg.get("stages") == [0, 5, 25, 50, 100]:
        return True, "Staged rollout config valid ([0, 5, 25, 50, 100])"
    return False, f"Unexpected rollout stages: {cfg.get('stages')}"


def _check_x86_workflow() -> Tuple[bool, str]:
    wf = REPO_ROOT / ".github" / "workflows" / "chapter-engine-x86.yml"
    if wf.exists():
        return True, "Native x86_64 CI workflow present (.github/workflows/chapter-engine-x86.yml)"
    return False, "Native x86_64 CI workflow missing"


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify Chapter Engine V2 release gates.")
    parser.add_argument("--shadow-log", type=str, default="", help="Path to production shadow JSONL log")
    parser.add_argument("--json", action="store_true", help="Emit JSON summary")
    args = parser.parse_args()

    auto_checks: List[Dict[str, Any]] = []
    for name, (ok, detail) in [
        ("eval_freeze_guard", _check_eval_frozen()),
        ("dockerfile_safe_defaults", _check_dockerfile_defaults(REPO_ROOT / "Dockerfile")),
        ("rollout_config", _check_rollout_config()),
        ("native_x86_ci_workflow", _check_x86_workflow()),
    ]:
        auto_checks.append({"gate": name, "passed": ok, "detail": detail})

    dev_count = _count_json_labels(REPO_ROOT / "gold" / "dev")
    test_count = _count_json_labels(REPO_ROOT / "gold" / "test")
    shadow_count = _count_jsonl_lines(Path(args.shadow_log)) if args.shadow_log else 0
    is_native_x86_linux = platform.system() == "Linux" and platform.machine() in ("x86_64", "AMD64")

    external_checks: List[Dict[str, Any]] = [
        {
            "gate": "gold_dev_corpus",
            "passed": dev_count >= 200,
            "detail": f"{dev_count}/200 reviewed real PDF labels in gold/dev/",
        },
        {
            "gate": "gold_test_corpus",
            "passed": test_count >= 300,
            "detail": f"{test_count}/300 blind-labeled real PDF labels in gold/test/",
        },
        {
            "gate": "live_shadow_audit",
            "passed": shadow_count >= 50,
            "detail": f"{shadow_count}/50 real shadow disagreements logged",
        },
        {
            "gate": "native_x86_linux_host",
            "passed": is_native_x86_linux,
            "detail": f"Current host is {platform.system()} {platform.machine()} (run GitHub Action chapter-engine-x86.yml on ubuntu-latest)",
        },
    ]

    auto_ok = all(c["passed"] for c in auto_checks)
    ext_ok = all(c["passed"] for c in external_checks)

    report = {
        "automated_engineering_gates_passed": auto_ok,
        "external_cutover_gates_passed": ext_ok,
        "automated_checks": auto_checks,
        "external_checks": external_checks,
    }

    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print("=== Chapter Engine V2 Release Gate Status ===")
        print("\nAutomated Engineering Gates:")
        for c in auto_checks:
            mark = "PASS" if c["passed"] else "FAIL"
            print(f"  [{mark}] {c['gate']}: {c['detail']}")
        print("\nExternal / Human / Hardware Cutover Gates:")
        for c in external_checks:
            mark = "PASS" if c["passed"] else "OPEN"
            print(f"  [{mark}] {c['gate']}: {c['detail']}")

    if not auto_ok:
        return 1
    return 0 if ext_ok else 2


if __name__ == "__main__":
    sys.exit(main())
