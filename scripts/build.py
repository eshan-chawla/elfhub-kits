#!/usr/bin/env python3
"""Check every kit in kits/, build its package into packages/, and write index.json.

    python3 scripts/build.py            check the kits, build missing packages, write index.json
    python3 scripts/build.py --check    check everything and change nothing (CI runs this)

The kits in kits/<slug>/ are the source: people write, review and diff them there. A package,
packages/<slug>-<version>.kit, is built once per version and never rewritten: a kit whose files
changed while its version didn't is refused, because hosts update a kit only when its version goes
up. index.json is the registry hosts read; it is written from the packages and never edited by hand.

The rules come from the Kit Spec 0.1 (https://github.com/eshan-chawla/kits-spec): the JSON Schemas
in schemas/ (copied from the spec), plus the rules a schema can't express. The page-code and
shell checks are a first filter for reviewers, not a proof that a kit is safe: read every file.

Needs: pip install -r requirements.txt (jsonschema, PyYAML).
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import sys
import zipfile
from pathlib import Path
from urllib.parse import urlsplit

try:
    import yaml
    from jsonschema import Draft202012Validator
    from referencing import Registry, Resource
except ImportError:
    sys.exit(
        "This needs jsonschema and PyYAML. Install them with:\n"
        "  python3 -m venv .venv && .venv/bin/pip install -r requirements.txt\n"
        "then run .venv/bin/python scripts/build.py"
    )

REPOSITORY_FOLDER = Path(__file__).resolve().parent.parent
KITS_FOLDER = REPOSITORY_FOLDER / "kits"
PACKAGES_FOLDER = REPOSITORY_FOLDER / "packages"
SCHEMAS_FOLDER = REPOSITORY_FOLDER / "schemas"
INDEX_FILE = REPOSITORY_FOLDER / "index.json"

REGISTRY_NAME = "elfhub kits"
REGISTRY_HOMEPAGE = "https://github.com/eshan-chawla/elfhub-kits"
KIT_SPEC_VERSION = "0.1"

SLUG_PATTERN = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
MAXIMUM_SLUG_LENGTH = 64
MAXIMUM_SKILL_DESCRIPTION_LENGTH = 1024
MAXIMUM_FILES_IN_A_KIT = 1000
MAXIMUM_KIT_BYTES = 20 * 1024 * 1024
MAXIMUM_FILE_BYTES = 5 * 1024 * 1024
MAXIMUM_PAGE_CODE_CHARACTERS = 200_000
MAXIMUM_CHAIN_STEPS = 10

# The file each kind of command runs (Kit Spec §4). A chain has no file of its own.
CODE_FILE_FOR_KIND = {"page": "run.js", "terminal": "run.sh", "screen": "run.sh", "agent": "brief.md"}

# A package's files all have this time, so building the same files gives the same bytes.
FIXED_ZIP_TIMESTAMP = (1980, 1, 1, 0, 0, 0)

# Page code MUST NOT do these (page-runtime.md §3). Each is (what the rule forbids, pattern).
PAGE_CODE_FORBIDDEN_PATTERNS = [
    ("reaches the network (fetch)", r"\bfetch\s*\("),
    ("reaches the network (XMLHttpRequest)", r"\bXMLHttpRequest\b"),
    ("reaches the network (WebSocket)", r"\bWebSocket\b"),
    ("reaches the network (EventSource)", r"\bEventSource\b"),
    ("reaches the network (sendBeacon)", r"\bsendBeacon\b"),
    ("reaches the network (RTCPeerConnection)", r"\bRTCPeerConnection\b"),
    ("loads code (importScripts)", r"\bimportScripts\b"),
    ("loads code (dynamic import)", r"\bimport\s*\("),
    ("runs text as code (eval)", r"\beval\s*\("),
    ("runs text as code (Function)", r"\bFunction\s*\("),
    ("runs text as code (a timer given a string)", r"\bset(Timeout|Interval)\s*\(\s*[\"'`]"),
    ("reads cookies", r"\.\s*cookie\b"),
    ("decodes hidden content (atob)", r"\batob\s*\("),
    ("decodes hidden content (unescape)", r"\bunescape\s*\("),
    ("decodes hidden content (fromCharCode)", r"\bfromCharCode\b"),
    (
        "reaches a forbidden name through a string",
        r"\[\s*[\"'`](fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|eval|Function|cookie|atob|unescape|"
        r"fromCharCode|importScripts)[\"'`]\s*\]",
    ),
]

# Page code SHOULD avoid these (page-runtime.md §3): shown to the reviewer, not refused.
PAGE_CODE_REVIEW_PATTERNS = [
    ("reads the site's stored data", r"\b(localStorage|sessionStorage|indexedDB)\b"),
    ("goes to another address", r"\blocation\s*(=[^=]|\.assign\b|\.replace\b)|\bwindow\.open\s*\("),
    ("submits a form (needs the submit effect)", r"\.(submit|requestSubmit)\s*\("),
    ("touches a password, one-time-code or card field", r"password|one-time-code|cc-(number|csc|exp)"),
]

# Shell commands that reach the network need the network effect (Kit Spec §4.2).
SHELL_NETWORK_PATTERN = r"\b(curl|wget|nc|ncat|ssh|scp|sftp|rsync|ftp|telnet)\b"
# No kit here may shut down, restart, sleep or log out the computer.
SHELL_FORBIDDEN_PATTERNS = [
    ("shuts down, restarts or sleeps the computer", r"\b(shutdown|reboot|halt|pmset\s+sleepnow)\b"),
    ("logs the user out or restarts", r"\blaunchctl\s+(bootout|reboot)\b|osascript.*(log out|restart|shut down)"),
]


class Problems:
    """Collects what is wrong (refused) and what a reviewer should look at (warnings)."""

    def __init__(self) -> None:
        self.errors: list[str] = []
        self.warnings: list[str] = []

    def error(self, where: str, message: str) -> None:
        self.errors.append(f"{where}: {message}")

    def warning(self, where: str, message: str) -> None:
        self.warnings.append(f"{where}: {message}")


def load_schema_validators() -> dict[str, Draft202012Validator]:
    schema_registry = Registry()
    schemas_by_file_name = {}
    for schema_file in sorted(SCHEMAS_FOLDER.glob("*.schema.json")):
        schema = json.loads(schema_file.read_text(encoding="utf-8"))
        schemas_by_file_name[schema_file.name] = schema
        schema_registry = schema_registry.with_resource(schema["$id"], Resource.from_contents(schema))
    return {
        file_name: Draft202012Validator(schema, registry=schema_registry)
        for file_name, schema in schemas_by_file_name.items()
    }


def is_slug(candidate: str) -> bool:
    return len(candidate) <= MAXIMUM_SLUG_LENGTH and SLUG_PATTERN.match(candidate) is not None


def version_parts(version: str) -> tuple[int, int, int]:
    numbers = [int(part) for part in version.split(".")]
    while len(numbers) < 3:
        numbers.append(0)
    return (numbers[0], numbers[1], numbers[2])


def report_schema_errors(validator: Draft202012Validator, document: object, where: str, problems: Problems) -> None:
    for schema_error in sorted(validator.iter_errors(document), key=lambda found_error: list(found_error.path)):
        field_path = "/".join(str(part) for part in schema_error.path) or "(top level)"
        problems.error(where, f"{field_path}: {schema_error.message}")


def read_json_file(json_file: Path, where: str, problems: Problems) -> dict | None:
    try:
        parsed_document = json.loads(json_file.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as reading_error:
        problems.error(where, f"isn't readable JSON ({reading_error})")
        return None
    if not isinstance(parsed_document, dict):
        problems.error(where, "must be a JSON object")
        return None
    return parsed_document


def read_skill_frontmatter(skill_file: Path, where: str, problems: Problems) -> tuple[dict, str] | None:
    skill_text = skill_file.read_text(encoding="utf-8")
    frontmatter_match = re.match(r"^---\n(.*?)\n---\n?(.*)$", skill_text, re.DOTALL)
    if frontmatter_match is None:
        problems.error(where, "must start with YAML frontmatter between --- lines")
        return None
    try:
        frontmatter = yaml.safe_load(frontmatter_match.group(1))
    except yaml.YAMLError as yaml_error:
        problems.error(where, f"frontmatter isn't valid YAML ({yaml_error})")
        return None
    if not isinstance(frontmatter, dict):
        problems.error(where, "frontmatter must be a mapping")
        return None
    return frontmatter, frontmatter_match.group(2)


def kit_files(kit_folder: Path, kit_slug: str, problems: Problems) -> list[Path]:
    """Every file of the kit, sorted, after refusing links, hidden files and oversize kits."""
    collected_files = []
    total_bytes = 0
    for candidate in sorted(kit_folder.rglob("*")):
        relative_path = candidate.relative_to(kit_folder)
        where = f"kits/{kit_slug}/{relative_path.as_posix()}"
        if any(part.startswith(".") for part in relative_path.parts):
            problems.error(where, "hidden files and folders aren't allowed in a kit")
            continue
        if candidate.is_symlink():
            problems.error(where, "links aren't allowed in a kit")
            continue
        if candidate.is_dir():
            continue
        file_size = candidate.stat().st_size
        if file_size > MAXIMUM_FILE_BYTES:
            problems.error(where, f"is {file_size} bytes; a kit's file may be at most {MAXIMUM_FILE_BYTES}")
        total_bytes += file_size
        collected_files.append(candidate)
    if len(collected_files) > MAXIMUM_FILES_IN_A_KIT:
        problems.error(f"kits/{kit_slug}", f"has {len(collected_files)} files; at most {MAXIMUM_FILES_IN_A_KIT}")
    if total_bytes > MAXIMUM_KIT_BYTES:
        problems.error(f"kits/{kit_slug}", f"is {total_bytes} bytes; at most {MAXIMUM_KIT_BYTES}")
    return collected_files


def host_is_on_kit_sites(address_host: str, kit_sites: list[str]) -> bool:
    """A site covers its subdomains, and a leading www. is ignored (Kit Spec §3)."""
    normalized_host = address_host.lower().removeprefix("www.")
    for kit_site in kit_sites:
        normalized_site = kit_site.lower().removeprefix("www.")
        if normalized_host == normalized_site or normalized_host.endswith("." + normalized_site):
            return True
    return False


def check_page_code(code_file: Path, where: str, declared_effects: set[str], problems: Problems) -> None:
    page_code = code_file.read_text(encoding="utf-8")
    if len(page_code) > MAXIMUM_PAGE_CODE_CHARACTERS:
        problems.error(where, f"is {len(page_code)} characters; page code may be at most {MAXIMUM_PAGE_CODE_CHARACTERS}")
    for rule_description, rule_pattern in PAGE_CODE_FORBIDDEN_PATTERNS:
        if re.search(rule_pattern, page_code):
            problems.error(where, f"page code {rule_description}, which the Kit Spec forbids")
    for rule_description, rule_pattern in PAGE_CODE_REVIEW_PATTERNS:
        if rule_description.startswith("submits a form") and "submit" in declared_effects:
            continue
        if re.search(rule_pattern, page_code, re.IGNORECASE):
            problems.warning(where, f"page code {rule_description}: check it does only what its description says")


def check_shell_code(code_file: Path, where: str, declared_effects: set[str], problems: Problems) -> None:
    shell_code = code_file.read_text(encoding="utf-8")
    for rule_description, rule_pattern in SHELL_FORBIDDEN_PATTERNS:
        if re.search(rule_pattern, shell_code, re.IGNORECASE):
            problems.error(where, f"the script {rule_description}, which no kit here may do")
    if re.search(SHELL_NETWORK_PATTERN, shell_code) and "network" not in declared_effects:
        problems.error(where, "the script reaches the network, so the command must declare the network effect")


def check_command(
    kit_slug: str,
    kit_document: dict,
    command_folder: Path,
    validators: dict[str, Draft202012Validator],
    problems: Problems,
) -> dict | None:
    command_slug = command_folder.name
    where = f"kits/{kit_slug}/commands/{command_slug}"
    if not is_slug(command_slug):
        problems.error(where, "a command's folder name must be a slug (lowercase letters, digits and single hyphens)")
    command_file = command_folder / "command.json"
    if not command_file.is_file():
        problems.error(where, "has no command.json")
        return None
    command_document = read_json_file(command_file, f"{where}/command.json", problems)
    if command_document is None:
        return None
    report_schema_errors(validators["command.schema.json"], command_document, f"{where}/command.json", problems)

    kit_effects = set(kit_document.get("effects", []))
    command_effects = set(command_document.get("effects", []))
    undeclared_effects = sorted(command_effects - kit_effects)
    if undeclared_effects:
        problems.error(where, f"has effects kit.json doesn't list: {', '.join(undeclared_effects)}")

    command_kind = command_document.get("kind")
    code_file_name = CODE_FILE_FOR_KIND.get(command_kind)
    if code_file_name is not None:
        code_file = command_folder / code_file_name
        if not code_file.is_file():
            problems.error(where, f"a {command_kind} command needs {code_file_name}")
        elif command_kind == "page":
            check_page_code(code_file, f"{where}/{code_file_name}", command_effects, problems)
        elif command_kind in ("terminal", "screen"):
            check_shell_code(code_file, f"{where}/{code_file_name}", command_effects, problems)

    kit_sites = kit_document.get("targets", {}).get("sites", [])
    if command_kind == "page":
        command_site = command_document.get("site")
        if command_site is not None and not host_is_on_kit_sites(command_site, kit_sites):
            problems.error(where, f"its site {command_site} isn't one of the kit's sites")
        page_address = command_document.get("page")
        if page_address is not None:
            page_address_parts = urlsplit(page_address.replace("{", "").replace("}", ""))
            if page_address_parts.scheme != "https":
                problems.error(where, "its page must be an https address")
            elif not host_is_on_kit_sites(page_address_parts.hostname or "", [command_site] if command_site else kit_sites):
                problems.error(where, f"its page {page_address} isn't on the kit's sites")
    if command_kind == "screen":
        kit_app_ids = {kit_app.get("id") for kit_app in kit_document.get("targets", {}).get("apps", [])}
        if command_document.get("app") not in kit_app_ids:
            problems.error(where, "a screen command's app must be one of the kit's targets.apps ids")
    if command_kind == "chain":
        chain_steps = command_document.get("steps", [])
        if not chain_steps:
            problems.error(where, "a chain needs steps")
        if len(chain_steps) > MAXIMUM_CHAIN_STEPS:
            problems.error(where, f"a chain may have at most {MAXIMUM_CHAIN_STEPS} steps")
    return command_document


def check_chain_steps(kit_slug: str, commands_by_slug: dict[str, dict], problems: Problems) -> None:
    """A chain's steps in this kit must exist, and the chain's effects must include theirs (Kit Spec §4.5)."""
    for command_slug, command_document in commands_by_slug.items():
        if command_document.get("kind") != "chain":
            continue
        chain_effects = set(command_document.get("effects", []))
        for chain_step in command_document.get("steps", []):
            step_target = str(chain_step.get("run", ""))
            step_kit_slug, _, step_command_slug = step_target.partition("/")
            if step_kit_slug != kit_slug:
                continue
            step_document = commands_by_slug.get(step_command_slug)
            if step_document is None:
                problems.error(f"kits/{kit_slug}/commands/{command_slug}", f"runs {step_target}, which doesn't exist")
                continue
            missing_effects = sorted(set(step_document.get("effects", [])) - chain_effects)
            if missing_effects:
                problems.error(
                    f"kits/{kit_slug}/commands/{command_slug}",
                    f"must include the effects of its step {step_target}: {', '.join(missing_effects)}",
                )


def check_kit(kit_folder: Path, validators: dict[str, Draft202012Validator], problems: Problems) -> dict | None:
    """Checks one kit folder; returns what packaging and the index need, or None when it can't be read."""
    kit_slug = kit_folder.name
    where = f"kits/{kit_slug}"
    if not is_slug(kit_slug):
        problems.error(where, "a kit's folder name is its slug: lowercase letters, digits and single hyphens")

    skill_file = kit_folder / "SKILL.md"
    kit_json_file = kit_folder / "kit.json"
    if not skill_file.is_file():
        problems.error(where, "has no SKILL.md")
        return None
    if not kit_json_file.is_file():
        problems.error(where, "has no kit.json (a folder without one is a plain skill, which this registry doesn't list)")
        return None

    frontmatter_and_body = read_skill_frontmatter(skill_file, f"{where}/SKILL.md", problems)
    kit_document = read_json_file(kit_json_file, f"{where}/kit.json", problems)
    if frontmatter_and_body is None or kit_document is None:
        return None
    frontmatter, skill_body = frontmatter_and_body
    report_schema_errors(validators["kit.schema.json"], kit_document, f"{where}/kit.json", problems)

    if frontmatter.get("name") != kit_slug:
        problems.error(f"{where}/SKILL.md", f"name must be the folder's name, {kit_slug}")
    skill_description = frontmatter.get("description")
    if not isinstance(skill_description, str) or not skill_description.strip():
        problems.error(f"{where}/SKILL.md", "needs a description")
    elif len(skill_description) > MAXIMUM_SKILL_DESCRIPTION_LENGTH:
        problems.error(f"{where}/SKILL.md", f"description is over {MAXIMUM_SKILL_DESCRIPTION_LENGTH} characters")
    skill_metadata = frontmatter.get("metadata") or {}
    if str(skill_metadata.get("kit-spec", "")) != KIT_SPEC_VERSION:
        problems.warning(f"{where}/SKILL.md", f'metadata should include kit-spec: "{KIT_SPEC_VERSION}"')
    if "license" in frontmatter and "license" in kit_document and frontmatter["license"] != kit_document["license"]:
        problems.error(where, "SKILL.md's license and kit.json's license must match")
    if "compatibility" not in frontmatter:
        problems.warning(f"{where}/SKILL.md", "should have a compatibility line saying commands need a Kit Spec host")
    for trust_word in ("official", "verified", "safe"):
        if trust_word in kit_document:
            problems.error(f"{where}/kit.json", f"must not claim trust ({trust_word}); the registry decides that")

    commands_folder = kit_folder / "commands"
    command_folders = sorted(entry for entry in commands_folder.iterdir() if entry.is_dir()) if commands_folder.is_dir() else []
    if not command_folders:
        problems.error(where, "has no commands (commands/<slug>/command.json)")
    commands_by_slug = {}
    for command_folder in command_folders:
        command_document = check_command(kit_slug, kit_document, command_folder, validators, problems)
        if command_document is not None:
            commands_by_slug[command_folder.name] = command_document
    check_chain_steps(kit_slug, commands_by_slug, problems)

    # SKILL.md must stand on its own: a Commands section naming every command (Kit Spec §2).
    commands_section = re.search(r"^##\s+Commands\s*$(.*?)(?=^##\s|\Z)", skill_body, re.MULTILINE | re.DOTALL)
    if commands_section is None:
        problems.error(f"{where}/SKILL.md", "needs a '## Commands' section listing every command")
    else:
        for command_slug in commands_by_slug:
            if f"`{command_slug}`" not in commands_section.group(1):
                problems.error(f"{where}/SKILL.md", f"its Commands section doesn't list `{command_slug}`")

    used_kinds = {command_document.get("kind") for command_document in commands_by_slug.values()}
    required_kinds = kit_document.get("requires", {}).get("kinds")
    if required_kinds is not None and not used_kinds <= set(required_kinds):
        problems.error(f"{where}/kit.json", f"requires.kinds must include every kind its commands use: {sorted(used_kinds)}")

    declared_effects = set(kit_document.get("effects", []))
    used_effects = set()
    for command_document in commands_by_slug.values():
        used_effects |= set(command_document.get("effects", []))
    unused_effects = sorted(declared_effects - used_effects)
    if unused_effects:
        problems.warning(f"{where}/kit.json", f"lists effects no command has: {', '.join(unused_effects)}")

    return {
        "slug": kit_slug,
        "kit": kit_document,
        "skill_description": skill_description if isinstance(skill_description, str) else "",
        "command_slugs": sorted(commands_by_slug),
        "files": kit_files(kit_folder, kit_slug, problems),
        "folder": kit_folder,
    }


def package_file_contents(checked_kit: dict) -> dict[str, bytes]:
    """The package's files by path, manifest.json included (Kit Spec §6)."""
    kit_document = checked_kit["kit"]
    files_by_path = {
        "kit/" + kit_file.relative_to(checked_kit["folder"]).as_posix(): kit_file.read_bytes()
        for kit_file in checked_kit["files"]
    }
    manifest = {
        "format": "kit-package",
        "formatVersion": 1,
        "kit": {
            "slug": checked_kit["slug"],
            "name": kit_document["name"],
            "version": kit_document["version"],
            "description": kit_document.get("description") or checked_kit["skill_description"],
        },
        "entries": [
            {"path": file_path, "size": len(file_bytes), "sha256": hashlib.sha256(file_bytes).hexdigest()}
            for file_path, file_bytes in sorted(files_by_path.items())
        ],
        "totals": {
            "entryCount": len(files_by_path),
            "byteCount": sum(len(file_bytes) for file_bytes in files_by_path.values()),
        },
    }
    manifest_bytes = (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
    return {"manifest.json": manifest_bytes, **dict(sorted(files_by_path.items()))}


def zip_package(files_by_path: dict[str, bytes]) -> bytes:
    """Stored (not compressed) with fixed times and order, so the same files give the same bytes."""
    package_buffer = io.BytesIO()
    with zipfile.ZipFile(package_buffer, "w", compression=zipfile.ZIP_STORED) as package_archive:
        for file_path, file_bytes in files_by_path.items():
            archive_entry = zipfile.ZipInfo(file_path, date_time=FIXED_ZIP_TIMESTAMP)
            archive_entry.create_system = 3
            archive_entry.external_attr = 0o100644 << 16
            archive_entry.compress_type = zipfile.ZIP_STORED
            package_archive.writestr(archive_entry, file_bytes)
    return package_buffer.getvalue()


def read_package(package_file: Path, problems: Problems) -> dict[str, bytes] | None:
    """A built package's files by path, refusing anything a build wouldn't have made."""
    where = f"packages/{package_file.name}"
    try:
        with zipfile.ZipFile(package_file) as package_archive:
            if package_archive.comment:
                problems.error(where, "has a zip comment; rebuild it with scripts/build.py")
            files_by_path = {}
            for archive_entry in package_archive.infolist():
                if archive_entry.is_dir() or archive_entry.filename in files_by_path:
                    problems.error(where, f"has an unexpected entry {archive_entry.filename}; rebuild it")
                    continue
                files_by_path[archive_entry.filename] = package_archive.read(archive_entry)
            return files_by_path
    except (OSError, zipfile.BadZipFile) as reading_error:
        problems.error(where, f"isn't a readable package ({reading_error})")
        return None


def package_file_for(kit_slug: str, kit_version: str) -> Path:
    return PACKAGES_FOLDER / f"{kit_slug}-{kit_version}.kit"


def packaged_versions(kit_slug: str) -> list[str]:
    version_pattern = re.compile(rf"^{re.escape(kit_slug)}-([0-9]+\.[0-9]+(?:\.[0-9]+)?)\.kit$")
    found_versions = []
    for package_file in PACKAGES_FOLDER.glob(f"{kit_slug}-*.kit"):
        version_match = version_pattern.match(package_file.name)
        if version_match:
            found_versions.append(version_match.group(1))
    return found_versions


def index_entry(checked_kit: dict, package_bytes: bytes) -> dict:
    """The registry entry: the package's size and hash, plus kit.json's fields hosts filter by (registry.md §1)."""
    kit_document = checked_kit["kit"]
    kit_targets = kit_document.get("targets", {})
    registry_entry = {
        "slug": checked_kit["slug"],
        "name": kit_document["name"],
        "description": kit_document.get("description") or checked_kit["skill_description"],
        "version": kit_document["version"],
        "file": f"packages/{package_file_for(checked_kit['slug'], kit_document['version']).name}",
        "size": len(package_bytes),
        "sha256": hashlib.sha256(package_bytes).hexdigest(),
        "kitSpec": kit_document["kitSpec"],
    }
    if "publisher" in kit_document:
        registry_entry["publisher"] = kit_document["publisher"]
    registry_entry["sites"] = kit_targets.get("sites", [])
    registry_entry["apps"] = kit_targets.get("apps", [])
    registry_entry["effects"] = kit_document["effects"]
    registry_entry["commands"] = checked_kit["command_slugs"]
    if "categories" in kit_document:
        registry_entry["categories"] = kit_document["categories"]
    return registry_entry


def main() -> int:
    argument_parser = argparse.ArgumentParser(description="Check the kits, build their packages and write index.json.")
    argument_parser.add_argument("--check", action="store_true", help="check everything and change nothing")
    arguments = argument_parser.parse_args()
    only_checking = arguments.check

    problems = Problems()
    validators = load_schema_validators()
    PACKAGES_FOLDER.mkdir(exist_ok=True)

    for stray_entry in sorted(KITS_FOLDER.iterdir()):
        if not stray_entry.is_dir() and not stray_entry.name.startswith("."):
            problems.error(f"kits/{stray_entry.name}", "kits/ holds only kit folders")
    checked_kits = [
        checked_kit
        for kit_folder in sorted(entry for entry in KITS_FOLDER.iterdir() if entry.is_dir() and not entry.name.startswith("."))
        if (checked_kit := check_kit(kit_folder, validators, problems)) is not None
    ]
    if problems.errors:
        return finish(problems, only_checking, wrote_files=[])

    written_files = []
    registry_entries = []
    for checked_kit in checked_kits:
        kit_slug = checked_kit["slug"]
        kit_version = checked_kit["kit"]["version"]
        package_file = package_file_for(kit_slug, kit_version)
        expected_contents = package_file_contents(checked_kit)

        newer_versions = [
            packaged_version
            for packaged_version in packaged_versions(kit_slug)
            if version_parts(packaged_version) > version_parts(kit_version)
        ]
        if newer_versions:
            problems.error(f"kits/{kit_slug}", f"version {kit_version} is lower than its package {max(newer_versions, key=version_parts)}")
            continue

        if package_file.exists():
            existing_contents = read_package(package_file, problems)
            if existing_contents is None:
                continue
            if existing_contents != expected_contents:
                problems.error(
                    f"kits/{kit_slug}",
                    f"its files changed but its version didn't: raise version in kit.json (packages/{package_file.name} "
                    "is already published and never rewritten)",
                )
                continue
            package_bytes = package_file.read_bytes()
        elif only_checking:
            problems.error(f"kits/{kit_slug}", f"packages/{package_file.name} isn't built: run python3 scripts/build.py")
            continue
        else:
            package_bytes = zip_package(expected_contents)
            package_file.write_bytes(package_bytes)
            written_files.append(f"packages/{package_file.name}")
        registry_entries.append(index_entry(checked_kit, package_bytes))

    if problems.errors:
        return finish(problems, only_checking, wrote_files=written_files)

    registry_index = {
        "format": "kit-registry",
        "formatVersion": 1,
        "name": REGISTRY_NAME,
        "homepage": REGISTRY_HOMEPAGE,
        "kits": registry_entries,
    }
    report_schema_errors(validators["registry-index.schema.json"], registry_index, "index.json", problems)
    index_text = json.dumps(registry_index, indent=2, ensure_ascii=False) + "\n"
    current_index_text = INDEX_FILE.read_text(encoding="utf-8") if INDEX_FILE.exists() else ""
    if index_text != current_index_text:
        if only_checking:
            problems.error("index.json", "doesn't match the kits and packages: run python3 scripts/build.py")
        else:
            INDEX_FILE.write_text(index_text, encoding="utf-8")
            written_files.append("index.json")
    return finish(problems, only_checking, wrote_files=written_files, kit_count=len(registry_entries))


def finish(problems: Problems, only_checking: bool, wrote_files: list[str], kit_count: int | None = None) -> int:
    for warning_line in problems.warnings:
        print(f"review   {warning_line}")
    for error_line in problems.errors:
        print(f"ERROR    {error_line}")
    for written_file in wrote_files:
        print(f"wrote    {written_file}")
    if problems.errors:
        print(f"\n{len(problems.errors)} problem(s): nothing is ready to publish.")
        return 1
    if only_checking:
        print(f"ok: {kit_count} kit(s), every package and index.json match the kits.")
    else:
        print(f"ok: {kit_count} kit(s) built and listed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
