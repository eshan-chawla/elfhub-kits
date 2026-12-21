#!/usr/bin/env python3
"""Try a terminal command on this computer, without a Kit Spec host.

    python3 scripts/try-terminal.py <kit> <command> [--input name=value ...] [--yes] [--keep]

It runs the command's run.sh the way the Kit Spec says a host does (spec/kit-spec.md §4.2): with /bin/sh, in an empty
scratch folder, with an environment built from nothing but PATH, HOME, LANG, TMPDIR, KIT_COMMAND_FOLDER and one
KIT_INPUT_<NAME> per input, stopped at the command's timeoutSeconds. Then it shows the result: the JSON the script
printed, or its last line.

The script runs as you, with your access: read run.sh before trying someone else's kit. It asks before running unless
you pass --yes. Standard library only: no setup needed.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
from pathlib import Path

from kit_common import DEFAULT_TIMEOUT_SECONDS, command_inputs, load_kit_and_command, stop


def environment_variable_name(input_name: str) -> str:
    """full-name → KIT_INPUT_FULL_NAME (Kit Spec §4.2)."""
    return "KIT_INPUT_" + re.sub(r"[^A-Za-z0-9]", "_", input_name).upper()


def environment_value(input_value) -> str:
    if isinstance(input_value, bool):
        return "true" if input_value else "false"
    return str(input_value)


def reported_result(standard_output: str) -> str:
    """The JSON the script printed, or its last line of output."""
    trimmed_output = standard_output.strip()
    if not trimmed_output:
        return "(nothing printed)"
    try:
        return json.dumps(json.loads(trimmed_output), indent=2, ensure_ascii=False)
    except json.JSONDecodeError:
        return trimmed_output.splitlines()[-1]


def main() -> None:
    argument_parser = argparse.ArgumentParser(description="Run a terminal command the way a Kit Spec host would.")
    argument_parser.add_argument("kit", help="the kit's slug (its folder in kits/)")
    argument_parser.add_argument("command", help="the command's slug (its folder in commands/)")
    argument_parser.add_argument("--input", action="append", default=[], metavar="NAME=VALUE", help="an input; repeat for more")
    argument_parser.add_argument("--yes", action="store_true", help="run without asking first")
    argument_parser.add_argument("--keep", action="store_true", help="keep the scratch folder to look at what it wrote")
    arguments = argument_parser.parse_args()

    kit_document, command_document, command_folder = load_kit_and_command(arguments.kit, arguments.command)
    command_kind = command_document.get("kind")
    if command_kind == "screen":
        stop("Screen commands call the host's step tool ($KIT_ACT), so they can only be tried in a host such as elfhub.")
    if command_kind != "terminal":
        stop(f"{arguments.kit}/{arguments.command} is a {command_kind} command; try-terminal tries terminal commands "
             "(use scripts/try-page.py for page ones)")
    script_file = command_folder / "run.sh"
    if not script_file.is_file():
        stop(f"kits/{arguments.kit}/commands/{arguments.command} has no run.sh")

    run_inputs = command_inputs(command_document, arguments.input)
    timeout_seconds = command_document.get("timeoutSeconds", DEFAULT_TIMEOUT_SECONDS)
    effects = command_document.get("effects", [])

    print(f"{arguments.kit}/{arguments.command}: {command_document.get('description', '')}")
    print(f"Effects: {', '.join(effects)}. Script: {script_file}")
    if not arguments.yes:
        if not sys.stdin.isatty():
            stop("Pass --yes to run without being asked.")
        if input("It runs as you, with your access. Run it? [y/N] ").strip().lower() not in ("y", "yes"):
            print("Not run.")
            return

    scratch_folder = Path(tempfile.mkdtemp(prefix=f"kit-{arguments.kit}-{arguments.command}-"))
    run_environment = {
        "PATH": "/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin",
        "HOME": os.environ.get("HOME", str(scratch_folder)),
        "LANG": os.environ.get("LANG", "en_US.UTF-8"),
        "TMPDIR": str(scratch_folder),
        "KIT_COMMAND_FOLDER": str(command_folder.resolve()),
    }
    for input_name, input_value in run_inputs.items():
        run_environment[environment_variable_name(input_name)] = environment_value(input_value)

    # Its own process group, so a timeout stops everything the script started, as a host does.
    running_script = subprocess.Popen(
        ["/bin/sh", str(script_file.resolve())],
        cwd=scratch_folder,
        env=run_environment,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        start_new_session=True,
    )
    try:
        standard_output, standard_error = running_script.communicate(timeout=timeout_seconds)
    except subprocess.TimeoutExpired:
        os.killpg(running_script.pid, signal.SIGKILL)
        standard_output, _ = running_script.communicate()
        print(f"\nStopped: it ran past its timeoutSeconds ({timeout_seconds} s), so a host would stop it too.")
        if standard_output.strip():
            print("Output before it stopped:\n" + standard_output.rstrip())
        sys.exit(1)
    finally:
        if arguments.keep:
            print(f"Scratch folder kept: {scratch_folder}")
        else:
            shutil.rmtree(scratch_folder, ignore_errors=True)

    if standard_error.strip():
        print("\nStandard error:\n" + standard_error.rstrip())
    if running_script.returncode != 0:
        print(f"\nFailed (exit {running_script.returncode}). A host reports standard error as the reason.")
        sys.exit(1)
    print("\nResult:\n" + reported_result(standard_output))


if __name__ == "__main__":
    main()
