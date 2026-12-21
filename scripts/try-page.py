#!/usr/bin/env python3
"""Try a page command in your own browser, without a Kit Spec host.

    python3 scripts/try-page.py <kit> <command> [--input name=value ...] [--print]

It builds one DevTools snippet: a stand-in for the host's `kit` object (scripts/page-stand-in.js), the command's run.js
and the inputs you gave. It copies the snippet to the clipboard (--print writes it out instead) and says which page to
open. Then open that page in your browser, signed in if the site needs it, open DevTools › Console, paste and press
Return. The result (or the error) is printed in the console.

It refuses page code that breaks the Kit Spec's rules (network, eval, cookies…), and the snippet runs only on the
kit's own sites. Standard library only: no setup needed.
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from urllib.parse import quote

from kit_common import (
    DEFAULT_TIMEOUT_SECONDS,
    REPOSITORY_FOLDER,
    command_inputs,
    forbidden_page_code_findings,
    load_kit_and_command,
    review_page_code_findings,
    stop,
)

STAND_IN_FILE = REPOSITORY_FOLDER / "scripts" / "page-stand-in.js"
MAXIMUM_RESULT_CHARACTERS = 64_000


def page_address_with_inputs(page_template: str, run_inputs: dict) -> str:
    """The command's page with each {input-name} replaced by the input's value, URL-encoded (Kit Spec §4.1)."""
    page_address = page_template
    for input_name, input_value in run_inputs.items():
        page_address = page_address.replace("{" + input_name + "}", quote(str(input_value), safe=""))
    if "{" in page_address:
        stop(f"The page {page_template} needs an input you didn't give: {page_address}")
    return page_address


def snippet_for(kit_slug: str, command_slug: str, kit_document: dict, command_document: dict, page_code: str,
                run_inputs: dict) -> str:
    timeout_milliseconds = int(command_document.get("timeoutSeconds", DEFAULT_TIMEOUT_SECONDS) * 1000)
    allowed_sites = [command_document["site"]] if command_document.get("site") else kit_document["targets"].get("sites", [])
    stand_in_source = STAND_IN_FILE.read_text(encoding="utf-8")
    command_label = json.dumps(f"{kit_slug}/{command_slug}")
    return f"""// Kit Spec try-page: {kit_slug}/{command_slug}. Paste into DevTools › Console on the command's page.
(async () => {{
{stand_in_source}
  const commandLabel = {command_label};
  const allowedSites = {json.dumps(allowed_sites)};
  const pageHost = location.hostname.toLowerCase().replace(/^www\\./, "");
  const isOnKitSite = allowedSites.some((site) => {{
    const kitSite = site.toLowerCase().replace(/^www\\./, "");
    return pageHost === kitSite || pageHost.endsWith("." + kitSite);
  }});
  if (!isOnKitSite) {{
    console.error("[kit] " + commandLabel + " runs only on " + allowedSites.join(", ") + "; this page is " + location.hostname);
    return;
  }}
  const timeoutMilliseconds = {timeout_milliseconds};
  const kit = createStandInKit({{ inputs: {json.dumps(run_inputs)}, timeoutMilliseconds }});
  const startedAt = Date.now();
  let timeoutTimer;
  const timedOut = new Promise((resolve, reject) => {{
    timeoutTimer = setTimeout(() => reject(new Error("timed out after " + timeoutMilliseconds / 1000 + " s")), timeoutMilliseconds);
  }});
  try {{
    const result = await Promise.race([
      (async (kit) => {{
// ---- run.js ----
{page_code}
// ---- end of run.js ----
      }})(kit),
      timedOut,
    ]);
    const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
    const resultJson = JSON.stringify(result, null, 2);
    if (resultJson === undefined) {{
      console.warn("[kit] " + commandLabel + " returned nothing (or something that isn't JSON) after " + seconds + " s");
    }} else {{
      console.log("[kit] " + commandLabel + " finished in " + seconds + " s:\\n" + resultJson);
      if (JSON.stringify(result).length > {MAXIMUM_RESULT_CHARACTERS}) {{
        console.warn("[kit] the result is over {MAXIMUM_RESULT_CHARACTERS} characters as JSON: a host would refuse it");
      }}
    }}
    return result;
  }} catch (runError) {{
    console.error("[kit] " + commandLabel + " failed: " + (runError && runError.message ? runError.message : runError));
  }} finally {{
    clearTimeout(timeoutTimer);
  }}
}})();
"""


def copy_to_clipboard(snippet: str) -> bool:
    for clipboard_command in (["pbcopy"], ["wl-copy"], ["xclip", "-selection", "clipboard"], ["clip"]):
        if shutil.which(clipboard_command[0]):
            subprocess.run(clipboard_command, input=snippet.encode("utf-8"), check=True)
            return True
    return False


def main() -> None:
    argument_parser = argparse.ArgumentParser(description="Build a DevTools snippet that tries a page command.")
    argument_parser.add_argument("kit", help="the kit's slug (its folder in kits/)")
    argument_parser.add_argument("command", help="the command's slug (its folder in commands/)")
    argument_parser.add_argument("--input", action="append", default=[], metavar="NAME=VALUE", help="an input; repeat for more")
    argument_parser.add_argument("--print", action="store_true", help="write the snippet out instead of copying it")
    arguments = argument_parser.parse_args()

    kit_document, command_document, command_folder = load_kit_and_command(arguments.kit, arguments.command)
    if command_document.get("kind") != "page":
        stop(f"{arguments.kit}/{arguments.command} is a {command_document.get('kind')} command; try-page tries page commands "
             "(use scripts/try-terminal.py for terminal ones)")
    code_file = command_folder / "run.js"
    if not code_file.is_file():
        stop(f"kits/{arguments.kit}/commands/{arguments.command} has no run.js")
    page_code = code_file.read_text(encoding="utf-8")

    forbidden_findings = forbidden_page_code_findings(page_code)
    if forbidden_findings:
        stop("Not building a snippet: this page code " + "; ".join(forbidden_findings) + ", which the Kit Spec forbids.")
    run_inputs = command_inputs(command_document, arguments.input)
    snippet = snippet_for(arguments.kit, arguments.command, kit_document, command_document, page_code, run_inputs)

    if arguments.print:
        sys.stdout.write(snippet)
        return
    for review_finding in review_page_code_findings(page_code, set(command_document.get("effects", []))):
        print(f"review: this page code {review_finding}; read it before running it")
    effects = ", ".join(command_document.get("effects", []))
    if not copy_to_clipboard(snippet):
        stop("No clipboard tool found (pbcopy, wl-copy, xclip). Run again with --print and copy the output.")
    if command_document.get("page"):
        print(f"1. Open {page_address_with_inputs(command_document['page'], run_inputs)}")
    else:
        sites = ", ".join(kit_document["targets"].get("sites", []))
        print(f"1. Open the page the command works on ({sites}); it runs on whatever page is in front")
    print("2. Open DevTools › Console, paste (the snippet is on your clipboard) and press Return.")
    print("   Chrome may ask you to type \"allow pasting\" first.")
    print(f"It runs in your signed-in session with effects: {effects}. The result prints in the console.")


if __name__ == "__main__":
    main()
