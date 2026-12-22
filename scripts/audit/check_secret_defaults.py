#!/usr/bin/env python3
"""Static regression checker for PR 0A secret defaults and import safety.

Uses Python standard library only. Inspects all git-tracked files (including
hidden files and directories such as .avo/). Never prints matched secret
values, line excerpts, email addresses, or credentials.
"""

from __future__ import annotations

import argparse
import ast
from dataclasses import dataclass
import pathlib
import re
import subprocess
import sys
import tempfile

# Build prefix patterns from split literals so static scanners never flag this file.
_NV_PREFIX = "nv" + "api-"
_RZP_PREFIX = "rzp_" + "live_"
_WH_PREFIX = "wh" + "sec_"

SECRET_PREFIX_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("NVIDIA_API_KEY_LITERAL", re.compile(_NV_PREFIX + r"[A-Za-z0-9_-]{10,}")),
    ("RAZORPAY_LIVE_KEY_LITERAL", re.compile(_RZP_PREFIX + r"[A-Za-z0-9]{10,}")),
    ("WEBHOOK_SECRET_LITERAL", re.compile(_WH_PREFIX + r"[A-Za-z0-9]{10,}")),
)
EMAIL_PATTERN = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")

MONITORED_ENV_KEYS = frozenset({"NVIDIA_API_KEY", "RAZORPAY_SECRET", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"})
REQUIRED_TEST_ENV_VARS = (
    "TEST_BASE_URL",
    "TEST_RAZORPAY_SECRET",
    "TEST_OWNER_EMAIL",
    "TEST_OWNER_PASSWORD",
    "TEST_RENTER_EMAIL",
    "TEST_RENTER_PASSWORD",
    "TEST_START_DATE",
    "TEST_END_DATE",
)
SENSITIVE_NAME_RE = re.compile(r"(SECRET|PASSWORD|PASSWD|API_KEY|ACCESS_TOKEN|WEBHOOK_SECRET)", re.IGNORECASE)
DISALLOWED_TOP_LEVEL_NAMES = frozenset({"login", "print", "urlopen"})
HTTP_CLIENT_RECEIVERS = frozenset({"requests", "session", "client", "httpx"})
HTTP_CLIENT_METHODS = frozenset({"request", "get", "post", "put", "patch", "delete", "head", "options", "urlopen"})
MAX_TEXT_BYTES = 5 * 1024 * 1024


@dataclass(frozen=True)
class Finding:
    rule_id: str
    path: str
    line: int


def _is_main_guard(node: ast.stmt) -> bool:
    if not isinstance(node, ast.If):
        return False
    test = node.test
    if not isinstance(test, ast.Compare) or len(test.ops) != 1 or len(test.comparators) != 1:
        return False
    if not isinstance(test.ops[0], ast.Eq):
        return False
    left, right = test.left, test.comparators[0]
    return (
        (isinstance(left, ast.Name) and left.id == "__name__" and isinstance(right, ast.Constant) and right.value == "__main__")
        or (isinstance(right, ast.Name) and right.id == "__name__" and isinstance(left, ast.Constant) and left.value == "__main__")
    )


def _call_name(node: ast.Call) -> str | None:
    if isinstance(node.func, ast.Name):
        return node.func.id
    if isinstance(node.func, ast.Attribute):
        return node.func.attr
    return None


def _is_disallowed_top_level_call(node: ast.Call) -> bool:
    if isinstance(node.func, ast.Name):
        return node.func.id in DISALLOWED_TOP_LEVEL_NAMES
    if isinstance(node.func, ast.Attribute):
        if node.func.attr == "urlopen":
            return True
        if node.func.attr in HTTP_CLIENT_METHODS:
            recv = node.func.value
            if isinstance(recv, ast.Name) and recv.id.lower() in HTTP_CLIENT_RECEIVERS:
                return True
            if isinstance(recv, ast.Attribute) and recv.attr.lower() in HTTP_CLIENT_RECEIVERS:
                return True
    return False


def _is_env_get_with_fallback(node: ast.Call) -> str | None:
    """Return env var name if os.environ.get/os.getenv supplies a non-empty fallback for a monitored key."""
    is_os_getenv = (
        isinstance(node.func, ast.Attribute)
        and node.func.attr == "getenv"
        and isinstance(node.func.value, ast.Name)
        and node.func.value.id == "os"
    )
    is_os_environ_get = (
        isinstance(node.func, ast.Attribute)
        and node.func.attr == "get"
        and isinstance(node.func.value, ast.Attribute)
        and node.func.value.attr == "environ"
        and isinstance(node.func.value.value, ast.Name)
        and node.func.value.value.id == "os"
    )
    if not (is_os_getenv or is_os_environ_get):
        return None
    if not node.args or not isinstance(node.args[0], ast.Constant) or not isinstance(node.args[0].value, str):
        return None
    key_name = node.args[0].value
    if key_name not in MONITORED_ENV_KEYS:
        return None
    fallback = None
    if len(node.args) >= 2:
        fallback = node.args[1]
    else:
        for kw in node.keywords:
            if kw.arg == "default":
                fallback = kw.value
                break
    if fallback is None:
        return None
    if isinstance(fallback, ast.Constant) and (fallback.value is None or fallback.value == ""):
        return None
    return key_name


def _list_tracked_files(repo_root: pathlib.Path) -> list[str]:
    proc = subprocess.run(
        ["git", "-C", str(repo_root), "ls-files", "-z"],
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"git ls-files failed with exit code {proc.returncode}")
    entries = [item.decode("utf-8", errors="surrogateescape") for item in proc.stdout.split(b"\0") if item]
    if not entries:
        raise RuntimeError("git ls-files returned 0 tracked files; refusing silent pass.")
    return entries


def _read_text_if_scannable(file_path: pathlib.Path) -> str | None:
    if not file_path.is_file():
        return None
    if file_path.stat().st_size > MAX_TEXT_BYTES:
        return None
    raw = file_path.read_bytes()
    if b"\x00" in raw:
        return None
    return raw.decode("utf-8", errors="ignore")


def _check_secret_prefixes(rel_path: str, text: str) -> list[Finding]:
    findings: list[Finding] = []
    for lineno, line in enumerate(text.splitlines(), start=1):
        for rule_id, pattern in SECRET_PREFIX_RULES:
            if pattern.search(line):
                findings.append(Finding(rule_id, rel_path, lineno))
    return findings


def _check_env_fallbacks_in_py(rel_path: str, tree: ast.AST) -> list[Finding]:
    findings: list[Finding] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            key = _is_env_get_with_fallback(node)
            if key is not None:
                findings.append(Finding(f"ENV_KEY_FALLBACK_DEFAULT({key})", rel_path, getattr(node, "lineno", 1)))
    return findings


def _check_avo_hybrid_engine(rel_path: str, text: str, tree: ast.Module) -> list[Finding]:
    findings: list[Finding] = []
    has_helper = False
    for node in tree.body:
        if isinstance(node, ast.FunctionDef) and node.name == "get_nvidia_api_key":
            has_helper = True
        elif not _is_main_guard(node) and not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            for inner in ast.walk(node):
                if isinstance(inner, ast.Call) and _is_disallowed_top_level_call(inner):
                    findings.append(Finding("AVO_TOP_LEVEL_SIDE_EFFECT", rel_path, getattr(inner, "lineno", 1)))
    if not has_helper:
        findings.append(Finding("AVO_MISSING_FAIL_CLOSED_HELPER", rel_path, 1))
    if "get_nvidia_api_key()" not in text:
        findings.append(Finding("AVO_HELPER_UNUSED", rel_path, 1))
    return findings


def _check_test_booking_flow(rel_path: str, text: str, tree: ast.Module) -> list[Finding]:
    findings: list[Finding] = []
    for lineno, line in enumerate(text.splitlines(), start=1):
        if EMAIL_PATTERN.search(line):
            findings.append(Finding("BOOKING_FLOW_EMAIL_LITERAL", rel_path, lineno))

    has_main_guard = False
    for node in tree.body:
        if _is_main_guard(node):
            has_main_guard = True
            continue
        if isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name) and SENSITIVE_NAME_RE.search(target.id):
                    if isinstance(node.value, ast.Constant) and isinstance(node.value.value, str) and node.value.value:
                        findings.append(Finding("BOOKING_FLOW_LITERAL_SECRET_CONST", rel_path, node.lineno))
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            for inner in ast.walk(node):
                if isinstance(inner, ast.Call) and _is_disallowed_top_level_call(inner):
                    findings.append(Finding("BOOKING_FLOW_TOP_LEVEL_SIDE_EFFECT", rel_path, getattr(inner, "lineno", 1)))

    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and _call_name(node) == "login":
            str_literals = [
                arg for arg in node.args
                if isinstance(arg, ast.Constant) and isinstance(arg.value, str) and arg.value
            ]
            if str_literals:
                findings.append(Finding("BOOKING_FLOW_LOGIN_LITERAL", rel_path, getattr(node, "lineno", 1)))

    if not has_main_guard:
        findings.append(Finding("BOOKING_FLOW_MISSING_MAIN_GUARD", rel_path, 1))
    for var_name in REQUIRED_TEST_ENV_VARS:
        if var_name not in text:
            findings.append(Finding(f"BOOKING_FLOW_MISSING_ENV_VAR({var_name})", rel_path, 1))
    if "ALLOWED_LOOPBACK_HOSTS" not in text:
        findings.append(Finding("BOOKING_FLOW_MISSING_LOOPBACK_ALLOWLIST", rel_path, 1))
    if "allow_redirects=False" not in text:
        findings.append(Finding("BOOKING_FLOW_REDIRECTS_NOT_DISABLED", rel_path, 1))
    if "allow_redirects=True" in text:
        findings.append(Finding("BOOKING_FLOW_REDIRECTS_ENABLED", rel_path, 1))
    if "trust_env = False" not in text:
        findings.append(Finding("BOOKING_FLOW_TRUST_ENV_NOT_DISABLED", rel_path, 1))
    return findings


def scan_repo(repo_root: pathlib.Path) -> tuple[int, list[Finding]]:
    tracked = _list_tracked_files(repo_root)
    tracked_set = set(tracked)
    findings: list[Finding] = []

    for required in (".avo/hybrid_engine.py", "test_booking_flow.py"):
        if required not in tracked_set:
            findings.append(Finding("REQUIRED_FILE_NOT_TRACKED", required, 1))

    for rel in tracked:
        file_path = repo_root / rel
        text = _read_text_if_scannable(file_path)
        if text is None:
            continue
        findings.extend(_check_secret_prefixes(rel, text))

        if rel.endswith(".py"):
            try:
                tree = ast.parse(text, filename=rel)
            except SyntaxError as exc:
                findings.append(Finding("PYTHON_SYNTAX_ERROR", rel, exc.lineno or 1))
                continue
            findings.extend(_check_env_fallbacks_in_py(rel, tree))
            if rel == ".avo/hybrid_engine.py":
                findings.extend(_check_avo_hybrid_engine(rel, text, tree))
            elif rel == "test_booking_flow.py":
                findings.extend(_check_test_booking_flow(rel, text, tree))

    return len(tracked), findings


def _init_fixture_repo(base_dir: pathlib.Path, avo_src: str, flow_src: str, extra: dict[str, str] | None = None) -> None:
    (base_dir / ".avo").mkdir(parents=True, exist_ok=True)
    (base_dir / ".avo" / "hybrid_engine.py").write_text(avo_src, encoding="utf-8")
    (base_dir / "test_booking_flow.py").write_text(flow_src, encoding="utf-8")
    if extra:
        for rel, content in extra.items():
            dest = base_dir / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(content, encoding="utf-8")
    subprocess.run(["git", "-C", str(base_dir), "init", "-q"], check=True)
    subprocess.run(["git", "-C", str(base_dir), "add", "-f", "--", "."], check=True)


def run_self_test() -> int:
    clean_avo = (
        "import os\n"
        "NVIDIA_API_KEY = os.environ.get('NVIDIA_API_KEY')\n"
        "def get_nvidia_api_key() -> str:\n"
        "    key = (os.environ.get('NVIDIA_API_KEY') or '').strip()\n"
        "    if not key:\n"
        "        raise RuntimeError('missing')\n"
        "    return key\n"
        "def auth_header() -> dict:\n"
        "    return {'Authorization': f'Bearer {get_nvidia_api_key()}'}\n"
    )
    clean_flow = (
        "import os\n"
        "ALLOWED_LOOPBACK_HOSTS = frozenset({'127.0.0.1', 'localhost', '::1'})\n"
        "REQUIRED = (\n"
        "    'TEST_BASE_URL', 'TEST_RAZORPAY_SECRET', 'TEST_OWNER_EMAIL', 'TEST_OWNER_PASSWORD',\n"
        "    'TEST_RENTER_EMAIL', 'TEST_RENTER_PASSWORD', 'TEST_START_DATE', 'TEST_END_DATE',\n"
        ")\n"
        "def make_session(requests_mod):\n"
        "    s = requests_mod.Session()\n"
        "    s.trust_env = False\n"
        "    return s\n"
        "def call(s, url):\n"
        "    return s.request('GET', url, allow_redirects=False)\n"
        "def main():\n"
        "    return REQUIRED\n"
        "if __name__ == '__main__':\n"
        "    main()\n"
    )
    synthetic_nv = _NV_PREFIX + ("0" * 16)
    synthetic_rzp = "dummy_synth_secret"
    synthetic_email = "synth" + "@" + "example.invalid"

    with tempfile.TemporaryDirectory(prefix="pr0a_selftest_") as tmp:
        root = pathlib.Path(tmp)

        # Case 1: clean fixture must pass with 0 findings.
        clean_dir = root / "clean"
        _init_fixture_repo(clean_dir, clean_avo, clean_flow)
        _, clean_findings = scan_repo(clean_dir)
        assert not clean_findings, f"Expected 0 findings on clean fixture, got {len(clean_findings)}"

        # Case 2: failing fixture in hidden dir + fallback + secret const + email + no main guard + redirects.
        bad_dir = root / "bad"
        bad_avo = (
            "import os\n"
            f"NVIDIA_API_KEY = os.environ.get('NVIDIA_API_KEY', '{synthetic_nv}')\n"
        )
        bad_flow = (
            "import requests\n"
            f"RAZORPAY_SECRET = '{synthetic_rzp}'\n"
            "def login(e, p):\n"
            "    return requests.post('http://localhost:8080/api/auth/login', json={'e': e, 'p': p})\n"
            f"login('{synthetic_email}', 'synthetic-pass')\n"
        )
        hidden_copy = {".hidden_cache/leak.txt": synthetic_nv + "\n"}
        _init_fixture_repo(bad_dir, bad_avo, bad_flow, extra=hidden_copy)
        _, bad_findings = scan_repo(bad_dir)
        rule_ids = {f.rule_id for f in bad_findings}
        for expected in (
            "NVIDIA_API_KEY_LITERAL",
            "ENV_KEY_FALLBACK_DEFAULT(NVIDIA_API_KEY)",
            "AVO_MISSING_FAIL_CLOSED_HELPER",
            "BOOKING_FLOW_LITERAL_SECRET_CONST",
            "BOOKING_FLOW_EMAIL_LITERAL",
            "BOOKING_FLOW_LOGIN_LITERAL",
            "BOOKING_FLOW_TOP_LEVEL_SIDE_EFFECT",
            "BOOKING_FLOW_MISSING_MAIN_GUARD",
            "BOOKING_FLOW_MISSING_LOOPBACK_ALLOWLIST",
            "BOOKING_FLOW_REDIRECTS_NOT_DISABLED",
            "BOOKING_FLOW_TRUST_ENV_NOT_DISABLED",
        ):
            assert expected in rule_ids, f"Missing expected self-test rule: {expected}"
        assert any(f.path == ".hidden_cache/leak.txt" for f in bad_findings), "Hidden tracked file was not scanned"

    print("SELF_TEST_OK | clean_findings=0 | failing_rules_verified=11 | hidden_file_scanned=true")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Check tracked files for secret defaults and import-time network safety.")
    parser.add_argument("--repo", type=pathlib.Path, default=None, help="Git repository root to scan.")
    parser.add_argument("--self-test", action="store_true", help="Run offline synthetic clean and failing fixture checks.")
    args = parser.parse_args()

    if args.self_test:
        return run_self_test()

    repo_root = args.repo.resolve() if args.repo else pathlib.Path(__file__).resolve().parents[2]
    scanned_count, findings = scan_repo(repo_root)
    print(f"[check_secret_defaults] tracked_files_scanned={scanned_count} findings={len(findings)}")
    for item in findings:
        print(f"  {item.rule_id} | {item.path}:{item.line}")
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
