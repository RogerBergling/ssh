#!/usr/bin/env python3
"""Static verification for the SSH Workbench repository.

Checks required files, local module references, security headers, packaging,
documentation links, learn/glossary cross-links and the anonymisation of
example data. This complements the unit tests; it does not run a browser.
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
PRIVATE_MARKERS_FILE = ROOT / "scripts" / "private-markers.txt"
ERRORS: list[str] = []
CHECKS = 0

# These are deliberately fake examples plus markers from the original request
# that must never be committed to a public repository.
DEFAULT_PRIVATE_MARKERS = [
    "private.invalid",
    "192.0.2.254",
    "ssh.bergling.net",
    "192.168.7.10",
    "sslh.bergling.internal",
    "backup_bergling_sk",
    "micro_bergling_sk",
    "stor_bergling_sk",
    "disk_bergling",
]


def check(condition: bool, message: str) -> None:
    global CHECKS
    CHECKS += 1
    if not condition:
        ERRORS.append(message)


def read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8")
    except FileNotFoundError:
        ERRORS.append(f"Missing required file: {path.relative_to(ROOT)}")
        return ""


def load_private_markers() -> list[str]:
    """Load fake defaults plus optional local/CI markers that are not published."""
    markers = list(DEFAULT_PRIVATE_MARKERS)
    if PRIVATE_MARKERS_FILE.is_file():
        try:
            markers.extend(
                line.strip()
                for line in PRIVATE_MARKERS_FILE.read_text(encoding="utf-8").splitlines()
                if line.strip() and not line.lstrip().startswith("#")
            )
        except OSError:
            pass
    markers.extend(
        line.strip()
        for line in os.environ.get("SSH_WORKBENCH_PRIVATE_MARKERS", "").splitlines()
        if line.strip()
    )
    return sorted(set(markers))


def require(path: str) -> None:
    check((ROOT / path).is_file(), f"Missing required file: {path}")


def main() -> int:
    for path in [
        "README.md",
        "SECURITY.md",
        "LICENSE",
        "package.json",
        "Dockerfile",
        "compose.yaml",
        ".dockerignore",
        ".editorconfig",
        ".gitattributes",
        "start.py",
        "docs/INSTALL.md",
        "public/index.html",
        "public/LICENSE.txt",
        "public/version.json",
        "public/assets/css/app.css",
        "public/assets/js/app.js",
        "public/assets/js/theme-init.js",
        "public/assets/js/ui.js",
        "public/assets/js/storage.js",
        "public/assets/js/version.js",
        "public/assets/js/ssh/tokenizer.js",
        "public/assets/js/ssh/parser.js",
        "public/assets/js/ssh/renderer.js",
        "public/assets/js/ssh/catalog.js",
        "public/assets/js/ssh/names.js",
        "public/assets/js/ssh/forwards.js",
        "public/assets/js/ssh/validation.js",
        "public/assets/js/ssh/bulk.js",
        "public/assets/js/ssh/builder.js",
        "public/assets/js/ssh/shell.js",
        "public/assets/js/ssh/diagram.js",
        "public/assets/js/ssh/diff.js",
        "public/assets/js/data/samples.js",
        "public/assets/js/data/learn.js",
        "public/assets/js/data/glossary.js",
        "public/assets/js/pages/home.js",
        "public/assets/js/pages/config.js",
        "public/assets/js/pages/bulk-edit.js",
        "public/assets/js/pages/connect.js",
        "public/assets/js/pages/learn.js",
        "public/assets/js/pages/glossary.js",
        "public/assets/js/pages/security.js",
        "scripts/smoke.py",
        "scripts/check-js.mjs",
        "docs/screenshots/home.png",
        "docs/screenshots/config.png",
        "docs/screenshots/builder.png",
        "docs/screenshots/bulk-edit.png",
        "docs/screenshots/diagram.png",
        "docs/screenshots/analyze.png",
        "docs/screenshots/learn.png",
        "docs/screenshots/security.png",
        ".github/workflows/ci.yml",
        ".github/workflows/docker-publish.yml",
        ".github/workflows/gitleaks.yml",
    ]:
        require(path)

    index = read(PUBLIC / "index.html")
    readme = read(ROOT / "README.md")
    check("docs/INSTALL.md" in readme, "README must link to the installation guide")
    check("SECURITY.md" in readme, "README must link to the security policy")
    install_guide = read(ROOT / "docs" / "INSTALL.md")
    for heading in ("## Requirements", "## Quick install", "## Security model", "## Troubleshooting"):
        check(heading in install_guide, f"docs/INSTALL.md is missing section: {heading}")
    security_policy = read(ROOT / "SECURITY.md")
    check("security/advisories/new" in security_policy, "SECURITY.md must explain private vulnerability reporting")
    check("Threat model" in security_policy, "SECURITY.md must document the threat model")

    # Local documentation links must resolve.
    for document in (ROOT / "README.md", ROOT / "docs" / "INSTALL.md", ROOT / "SECURITY.md"):
        content = read(document)
        for target in re.findall(r"\[[^\]]*\]\(([^)]+)\)", content):
            if target.startswith(("http://", "https://", "mailto:", "#")):
                continue
            path = target.split("#", 1)[0]
            if not path:
                continue
            resolved = (document.parent / path).resolve()
            check(resolved.is_file(), f"{document.relative_to(ROOT)} has broken local link: {target}")

    check("/assets/css/app.css" in index, "index.html must reference the local stylesheet")
    check("/assets/js/app.js" in index, "index.html must reference the local app module")
    check("/assets/js/theme-init.js" in index, "index.html must load the pre-paint theme init")
    check("/theme.js" in index, "index.html must load the runtime theme default")
    check(
        not re.search(r"<script(?![^>]*\bsrc=)[^>]*>", index),
        "index.html must not contain inline scripts (CSP script-src 'self')",
    )
    check(
        not re.search(r"<(?:link|script)[^>]+(?:href|src)=[\"']https?://", index),
        "index.html must not load external CSS or JavaScript",
    )
    check(
        not re.search(r"<link[^>]+rel=[\"']stylesheet[\"'][^>]+href=[\"'](?![/])", index),
        "stylesheet references must be local absolute paths",
    )
    check(
        not re.search(r"\bon(?:click|submit|input|change|load|error)\s*=", index),
        "index.html must not contain inline event handlers",
    )
    for marker in ("data-build-number", "data-live-clock", "data-build-date"):
        check(marker in index, f"index.html lacks the build stamp slot: {marker}")

    version_js = read(PUBLIC / "assets/js/version.js")
    for marker in ("hourCycle: 'h23'", "data-build-number", "buildNumber", "formatBuildDate"):
        check(marker in version_js, f"version.js missing build/clock marker: {marker}")

    # Local ES module imports must resolve.
    js_files = sorted((PUBLIC / "assets" / "js").rglob("*.js"))
    check(len(js_files) >= 20, "expected a multi-module JavaScript application")
    import_pattern = re.compile(r"(?:from\s+|import\s*\()\s*[\"'](\.[^\"']+)[\"']")
    for file in js_files:
        content = read(file)
        for target in import_pattern.findall(content):
            resolved = (file.parent / target).resolve()
            check(resolved.is_file(), f"{file.relative_to(ROOT)} imports missing module {target}")

    # Documentation slugs used by findings must exist.
    learn = read(PUBLIC / "assets/js/data/learn.js")
    article_slugs = set(re.findall(r"slug:\s*'([^']+)'", learn))
    check(len(article_slugs) >= 10, "expected at least ten learning articles")
    docs_slugs = set(re.findall(r"docs:\s*'([^']+)'", read(PUBLIC / "assets/js/ssh/validation.js")))
    docs_slugs.update(re.findall(r"docs:\s*'([^']+)'", read(PUBLIC / "assets/js/ssh/catalog.js")))
    for slug in sorted(docs_slugs):
        check(slug in article_slugs, f"UI links to missing learn article: {slug}")

    # Security headers in the Python server.
    start = read(ROOT / "start.py")
    for header in [
        "Content-Security-Policy",
        "script-src 'self'",
        "object-src 'none'",
        "frame-ancestors 'none'",
        "Referrer-Policy",
        "X-Content-Type-Options",
        "Cross-Origin-Opener-Policy",
        "Cross-Origin-Resource-Policy",
    ]:
        check(header in start, f"start.py is missing security header directive: {header}")
    check("list_directory" in start and "send_error(404" in start, "directory listing must be disabled")
    check("server_version" in start, "start.py must override the default server banner")
    check("version_string" in start, "start.py must not advertise the Python runtime")
    check("isprintable" in start, "start.py must sanitize request-log output")

    # Packaging.
    dockerfile = read(ROOT / "Dockerfile")
    check(
        bool(re.search(r"^USER\s+(?!root\b)\S+", dockerfile, re.MULTILINE)),
        "Dockerfile must run as a non-root user",
    )
    check("HEALTHCHECK" in dockerfile, "Dockerfile must define a healthcheck")
    check("public/version.json" in dockerfile, "Dockerfile must bake build metadata")
    compose = read(ROOT / "compose.yaml")
    check("ghcr.io/rogerbergling/ssh:latest" in compose, "compose must use the GHCR image")
    check("read_only: true" in compose, "compose must use a read-only filesystem")
    check("no-new-privileges:true" in compose, "compose must set no-new-privileges")
    check("cap_drop:" in compose, "compose must drop Linux capabilities")
    check("8006:8080" in compose, "compose must publish the documented port")
    check(not re.search(r"^\s*watchtower:", compose, re.MULTILINE), "compose must not include Watchtower")
    check("/var/run/docker.sock" not in compose, "compose must not mount the Docker socket")

    publish = read(ROOT / ".github/workflows/docker-publish.yml")
    check("ghcr.io" in publish, "publish workflow must target GHCR")
    check("linux/amd64,linux/arm64" in publish, "publish workflow must build multi-arch")
    check("packages: write" in publish, "publish workflow needs packages: write")

    # Version metadata.
    try:
        version = json.loads(read(PUBLIC / "version.json"))
        for key in ("version", "imageTag", "commit", "buildDate"):
            check(key in version, f"version.json is missing key: {key}")
    except json.JSONDecodeError:
        ERRORS.append("public/version.json is not valid JSON")

    package = json.loads(read(ROOT / "package.json"))
    check(package.get("type") == "module", "package.json must be an ES module package")
    check("node --test" in package.get("scripts", {}).get("test", ""), "npm test must run node --test")
    check(package.get("name") == "ssh-workbench", "package.json should identify SSH Workbench")

    # Personal data from the original request must not leak into examples or docs.
    forbidden = load_private_markers()
    text_files = [
        file for file in ROOT.rglob("*")
        if file.is_file()
        and ".git" not in file.parts
        and file.suffix in {".js", ".json", ".md", ".py", ".yml", ".yaml", ".html", ".css", ".cfg"}
    ]
    for file in text_files:
        if file.resolve() in (Path(__file__).resolve(), PRIVATE_MARKERS_FILE.resolve()):
            continue
        content = read(file)
        for marker in forbidden:
            check(marker not in content, f"private data marker '{marker}' found in {file.relative_to(ROOT)}")

    if ERRORS:
        print(f"verification failed: {len(ERRORS)} issue(s) across {CHECKS} checks\n")
        for error in ERRORS:
            print(f"  - {error}")
        print()
        return 1

    print(f"verification passed: {CHECKS} checks")
    return 0


if __name__ == "__main__":
    sys.exit(main())
