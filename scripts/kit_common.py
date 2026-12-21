"""What scripts/build.py, scripts/try-page.py and scripts/try-terminal.py share. Standard library only.

The page-code and shell rules come from the Kit Spec 0.1 (spec/page-runtime.md §3 and spec/kit-spec.md §4.2). They are a
first filter for reviewers, not a proof that code is safe.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

REPOSITORY_FOLDER = Path(__file__).resolve().parent.parent
KITS_FOLDER = REPOSITORY_FOLDER / "kits"

DEFAULT_TIMEOUT_SECONDS = 60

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


def forbidden_page_code_findings(page_code: str) -> list[str]:
    """What the page code does that the Kit Spec forbids; empty when nothing was found."""
    return [
        rule_description
        for rule_description, rule_pattern in PAGE_CODE_FORBIDDEN_PATTERNS
        if re.search(rule_pattern, page_code)
    ]


def review_page_code_findings(page_code: str, declared_effects: set[str]) -> list[str]:
    """What a reviewer should look at in the page code."""
    findings = []
    for rule_description, rule_pattern in PAGE_CODE_REVIEW_PATTERNS:
        if rule_description.startswith("submits a form") and "submit" in declared_effects:
            continue
        if re.search(rule_pattern, page_code, re.IGNORECASE):
            findings.append(rule_description)
    return findings


def stop(message: str) -> None:
    print(message, file=sys.stderr)
    sys.exit(2)


def load_kit_document(kit_slug: str) -> dict:
    """kit.json, or stops with a plain reason."""
    kit_json_file = KITS_FOLDER / kit_slug / "kit.json"
    if not kit_json_file.is_file():
        available_kits = sorted(entry.name for entry in KITS_FOLDER.iterdir() if (entry / "kit.json").is_file())
        stop(f"There's no kit kits/{kit_slug}/. Kits here: {', '.join(available_kits) or 'none'}")
    try:
        return json.loads(kit_json_file.read_text(encoding="utf-8"))
    except json.JSONDecodeError as reading_error:
        stop(f"kits/{kit_slug}/kit.json isn't valid JSON ({reading_error})")


def load_kit_and_command(kit_slug: str, command_slug: str) -> tuple[dict, dict, Path]:
    """kit.json, command.json and the command's folder, or stops with a plain reason."""
    kit_folder = KITS_FOLDER / kit_slug
    if not (kit_folder / "kit.json").is_file():
        available_kits = sorted(entry.name for entry in KITS_FOLDER.iterdir() if (entry / "kit.json").is_file())
        stop(f"There's no kit kits/{kit_slug}/. Kits here: {', '.join(available_kits) or 'none'}")
    command_folder = kit_folder / "commands" / command_slug
    if not (command_folder / "command.json").is_file():
        commands_folder = kit_folder / "commands"
        available_commands = sorted(
            entry.name for entry in commands_folder.iterdir() if (entry / "command.json").is_file()
        ) if commands_folder.is_dir() else []
        stop(f"kits/{kit_slug} has no command {command_slug}. Its commands: {', '.join(available_commands) or 'none'}")
    try:
        kit_document = json.loads((kit_folder / "kit.json").read_text(encoding="utf-8"))
        command_document = json.loads((command_folder / "command.json").read_text(encoding="utf-8"))
    except json.JSONDecodeError as reading_error:
        stop(f"kits/{kit_slug} has a file that isn't valid JSON ({reading_error}); run scripts/build.py to see more")
    return kit_document, command_document, command_folder


def command_inputs(command_document: dict, input_arguments: list[str]) -> dict:
    """The run's inputs from --input name=value arguments, typed and checked against the command's inputSchema."""
    input_schema = command_document.get("inputSchema") or {"type": "object", "properties": {}}
    declared_inputs = input_schema.get("properties", {})
    required_inputs = input_schema.get("required", [])

    given_inputs: dict = {}
    for input_argument in input_arguments:
        input_name, separator, raw_value = input_argument.partition("=")
        if not separator:
            stop(f"--input {input_argument}: write it as name=value")
        if input_name not in declared_inputs:
            stop(f"This command has no input {input_name}. Its inputs: {', '.join(declared_inputs) or 'none'}")
        given_inputs[input_name] = typed_input_value(input_name, declared_inputs[input_name], raw_value)

    for input_name, input_definition in declared_inputs.items():
        if input_name not in given_inputs and "default" in input_definition:
            given_inputs[input_name] = input_definition["default"]
    missing_inputs = [input_name for input_name in required_inputs if input_name not in given_inputs]
    if missing_inputs:
        described_inputs = "; ".join(
            f"{input_name}: {declared_inputs.get(input_name, {}).get('description', '')}" for input_name in missing_inputs
        )
        stop(f"Give the required input(s) with --input name=value ({described_inputs})")
    return given_inputs


def typed_input_value(input_name: str, input_definition: dict, raw_value: str):
    input_type = input_definition.get("type", "string")
    if input_definition.get("format") == "file":
        stop(f"{input_name} is a file input: only a host can hand page code a file, so try this command in a host")
    if input_type == "boolean":
        if raw_value.lower() not in ("true", "false"):
            stop(f"{input_name} is true or false")
        return raw_value.lower() == "true"
    if input_type in ("integer", "number"):
        try:
            number_value = int(raw_value) if input_type == "integer" else float(raw_value)
        except ValueError:
            stop(f"{input_name} must be {'a whole number' if input_type == 'integer' else 'a number'}")
        if "minimum" in input_definition and number_value < input_definition["minimum"]:
            stop(f"{input_name} must be at least {input_definition['minimum']}")
        if "maximum" in input_definition and number_value > input_definition["maximum"]:
            stop(f"{input_name} must be at most {input_definition['maximum']}")
        return number_value
    if "enum" in input_definition and raw_value not in input_definition["enum"]:
        stop(f"{input_name} must be one of: {', '.join(map(str, input_definition['enum']))}")
    if "maxLength" in input_definition and len(raw_value) > input_definition["maxLength"]:
        stop(f"{input_name} may be at most {input_definition['maxLength']} characters")
    if "pattern" in input_definition and not re.search(input_definition["pattern"], raw_value):
        stop(f"{input_name} doesn't match the pattern {input_definition['pattern']}")
    return raw_value
