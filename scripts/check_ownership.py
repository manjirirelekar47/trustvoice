"""Validate modified file paths against OWNERS.json (MR).

Usage:
    python scripts/check_ownership.py --owner MR --files backend/app/core/routers/health.py
    python scripts/check_ownership.py --owner SP --stdin
    python scripts/check_ownership.py --owner SG --git-diff origin/main...HEAD
"""

from __future__ import annotations

import argparse
import fnmatch
import json
import os
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
OWNERS_FILE = REPO_ROOT / "OWNERS.json"


def _normalize(path: str) -> str:
    return path.replace("\\", "/").lstrip("./")


def _matches(path: str, pattern: str) -> bool:
    norm_path = _normalize(path)
    norm_pat = _normalize(pattern)
    if norm_pat.endswith("/**"):
        prefix = norm_pat[:-3]
        return norm_path == prefix or norm_path.startswith(prefix + "/")
    return fnmatch.fnmatch(norm_path, norm_pat)


def resolve_rule(path: str, rules: list[dict]) -> dict | None:
    for rule in rules:
        if _matches(path, rule["pattern"]):
            return rule
    return None


def check_paths(owner: str, paths: list[str], allow_frozen: bool = False) -> list[str]:
    data = json.loads(OWNERS_FILE.read_text(encoding="utf-8"))
    rules = data.get("rules", [])
    violations: list[str] = []

    for raw_path in paths:
        path = _normalize(raw_path)
        if not path:
            continue
        rule = resolve_rule(path, rules)
        if rule is None:
            violations.append(f"UNOWNED path '{path}' (not listed in OWNERS.json)")
            continue
        rule_owner = rule["owner"]
        if rule_owner == "FROZEN":
            if not allow_frozen:
                violations.append(
                    f"FROZEN path '{path}' requires a contract-change PR approved by MR, SP, and SG"
                )
        elif rule_owner != owner:
            violations.append(
                f"OWNERSHIP violation on '{path}': owned by {rule_owner}, modified by {owner}"
            )
    return violations


def _infer_owner_from_branch(branch: str) -> str | None:
    mapping = {
        "feat/core": "MR",
        "feat/risk": "SP",
        "feat/academy": "SG",
    }
    return mapping.get(branch.strip())


def main() -> int:
    parser = argparse.ArgumentParser(description="Check file paths against OWNERS.json.")
    parser.add_argument("--owner", choices=["MR", "SP", "SG"], help="Owner code (MR, SP, SG)")
    parser.add_argument("--files", nargs="*", default=[], help="Explicit list of file paths")
    parser.add_argument("--stdin", action="store_true", help="Read file paths from stdin")
    parser.add_argument("--git-diff", metavar="RANGE", help="Check `git diff --name-only RANGE`")
    parser.add_argument(
        "--allow-frozen",
        action="store_true",
        help="Allow frozen paths (for Hour 0-1 setup or approved contract-change PRs)",
    )
    args = parser.parse_args()

    owner = args.owner or os.environ.get("TV_OWNER")
    if not owner and args.git_diff:
        branch = subprocess.check_output(
            ["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd=REPO_ROOT, text=True
        ).strip()
        owner = _infer_owner_from_branch(branch)

    if not owner:
        print("Error: specify --owner MR|SP|SG (or set TV_OWNER).", file=sys.stderr)
        return 2

    paths: list[str] = list(args.files)
    if args.stdin:
        paths.extend(line.strip() for line in sys.stdin if line.strip())
    if args.git_diff:
        diff_out = subprocess.check_output(
            ["git", "diff", "--name-only", args.git_diff], cwd=REPO_ROOT, text=True
        )
        paths.extend(line.strip() for line in diff_out.splitlines() if line.strip())

    violations = check_paths(owner, paths, allow_frozen=args.allow_frozen)
    if violations:
        print("Ownership check FAILED:")
        for item in violations:
            print(f"  - {item}")
        return 1

    print(f"Ownership check PASSED for {owner} ({len(paths)} path(s)).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
