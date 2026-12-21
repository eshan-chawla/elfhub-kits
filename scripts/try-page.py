#!/usr/bin/env python3
"""Try a page command without a Kit Spec host.

Run it in a real browser and get the result back (what a coding agent uses):

    python3 scripts/try-page.py <kit> <command> --run [--input name=value ...] [--times 3] [--allow <effect> ...]

Sign in to a kit's site once in the kit-development browser profile (it keeps you signed in):

    python3 scripts/try-page.py <kit> --sign-in

Or paste it into your own browser's DevTools yourself (no setup needed):

    python3 scripts/try-page.py <kit> <command> [--input name=value ...] [--print]

Every way uses the same stand-in for the host's `kit` object (scripts/page-stand-in.js), refuses page code that breaks
the Kit Spec's rules (network, eval, cookies…), and runs only on the kit's own sites. --run uses your installed Chrome
with a profile of its own (~/.kit-dev), runs the code in an isolated world as a host does, checks the page's address
before and after, and prints the result as JSON on standard output. It needs: pip install -r requirements-browser.txt

A command whose effects go beyond read, navigate and fill (submit, upload, publish, message, purchase, delete, account…)
runs with --run only when each such effect is named with --allow, because it acts on your real account.
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import time
from urllib.parse import quote

from kit_common import (
    DEFAULT_TIMEOUT_SECONDS,
    REPOSITORY_FOLDER,
    command_inputs,
    forbidden_page_code_findings,
    load_kit_and_command,
    load_kit_document,
    review_page_code_findings,
    stop,
)

STAND_IN_FILE = REPOSITORY_FOLDER / "scripts" / "page-stand-in.js"
MAXIMUM_RESULT_CHARACTERS = 64_000
EFFECTS_THAT_RUN_WITHOUT_ALLOW = {"read", "navigate", "fill"}


def page_address_with_inputs(page_template: str, run_inputs: dict) -> str:
    """The command's page with each {input-name} replaced by the input's value, URL-encoded (Kit Spec §4.1)."""
    page_address = page_template
    for input_name, input_value in run_inputs.items():
        page_address = page_address.replace("{" + input_name + "}", quote(str(input_value), safe=""))
    if "{" in page_address:
        stop(f"The page {page_template} needs an input you didn't give: {page_address}")
    return page_address


def allowed_sites_for(kit_document: dict, command_document: dict) -> list[str]:
    if command_document.get("site"):
        return [command_document["site"]]
    return kit_document.get("targets", {}).get("sites", [])


def timeout_milliseconds_for(command_document: dict) -> int:
    return int(command_document.get("timeoutSeconds", DEFAULT_TIMEOUT_SECONDS) * 1000)


def run_expression_for(command_document: dict, page_code: str, run_inputs: dict) -> str:
    """The expression --run evaluates: the stand-in, then run.js called with it, stopped at the command's timeout.
    It resolves to run.js's result or rejects with its error."""
    timeout_milliseconds = timeout_milliseconds_for(command_document)
    stand_in_source = STAND_IN_FILE.read_text(encoding="utf-8")
    return f"""(async () => {{
{stand_in_source}
  const kit = createStandInKit({{ inputs: {json.dumps(run_inputs)}, timeoutMilliseconds: {timeout_milliseconds} }});
  let timeoutTimer;
  const timedOut = new Promise((resolve, reject) => {{
    timeoutTimer = setTimeout(() => reject(new Error("timed out after {timeout_milliseconds / 1000:g} s")), {timeout_milliseconds});
  }});
  try {{
    return await Promise.race([
      (async (kit) => {{
// ---- run.js ----
{page_code}
// ---- end of run.js ----
      }})(kit),
      timedOut,
    ]);
  }} finally {{
    clearTimeout(timeoutTimer);
  }}
}})()"""


def devtools_snippet_for(kit_slug: str, command_slug: str, kit_document: dict, command_document: dict, page_code: str,
                         run_inputs: dict) -> str:
    """A snippet to paste into DevTools › Console: checks the site, runs, and prints the result or the error."""
    command_label = json.dumps(f"{kit_slug}/{command_slug}")
    return f"""// Kit Spec try-page: {kit_slug}/{command_slug}. Paste into DevTools › Console on the command's page.
(async () => {{
  const commandLabel = {command_label};
  const allowedSites = {json.dumps(allowed_sites_for(kit_document, command_document))};
  const pageHost = location.hostname.toLowerCase().replace(/^www\\./, "");
  const isOnKitSite = allowedSites.some((site) => {{
    const kitSite = site.toLowerCase().replace(/^www\\./, "");
    return pageHost === kitSite || pageHost.endsWith("." + kitSite);
  }});
  if (!isOnKitSite) {{
    console.error("[kit] " + commandLabel + " runs only on " + allowedSites.join(", ") + "; this page is " + location.hostname);
    return;
  }}
  const startedAt = Date.now();
  try {{
    const result = await {run_expression_for(command_document, page_code, run_inputs)};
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
  }}
}})();
"""


def copy_to_clipboard(snippet: str) -> bool:
    for clipboard_command in (["pbcopy"], ["wl-copy"], ["xclip", "-selection", "clipboard"], ["clip"]):
        if shutil.which(clipboard_command[0]):
            subprocess.run(clipboard_command, input=snippet.encode("utf-8"), check=True)
            return True
    return False


def note(message: str) -> None:
    """Progress goes to standard error, so standard output carries only the result."""
    print(message, file=sys.stderr)


def sign_in(kit_slug: str, arguments) -> None:
    from kit_browser import first_page, launch_browser, require_playwright, wait_until_closed

    kit_document = load_kit_document(kit_slug)
    kit_sites = kit_document.get("targets", {}).get("sites", [])
    if not kit_sites:
        stop(f"kits/{kit_slug} lists no sites")
    sync_playwright = require_playwright()
    with sync_playwright() as playwright:
        browser_context = launch_browser(playwright, arguments.browser, arguments.profile, headless=False)
        first_page(browser_context).goto(f"https://{kit_sites[0]}/")
        note(f"Sign in to {', '.join(kit_sites)} in the window that opened, then close it. The kit-development profile "
             "keeps you signed in for --run and inspect-page.py.")
        wait_until_closed(browser_context)
        browser_context.close()


def run_in_browser(kit_slug: str, command_slug: str, kit_document: dict, command_document: dict, page_code: str,
                   run_inputs: dict, arguments) -> int:
    from kit_browser import PageRunError, evaluate_in_isolated_world, first_page, host_is_on_sites, launch_browser, \
        require_playwright

    effects = command_document.get("effects", [])
    effects_needing_allow = sorted(set(effects) - EFFECTS_THAT_RUN_WITHOUT_ALLOW - set(arguments.allow))
    if effects_needing_allow:
        stop(f"{kit_slug}/{command_slug} has effects that act on your real account: {', '.join(effects_needing_allow)}. "
             f"Run it only if you mean to, with {' '.join('--allow ' + effect for effect in effects_needing_allow)}")

    if command_document.get("page"):
        page_address = page_address_with_inputs(command_document["page"], run_inputs)
    elif arguments.url:
        page_address = arguments.url
    else:
        stop("This command runs on the page already in front: give the page to open with --url")
    if arguments.url and command_document.get("page"):
        page_address = arguments.url
    allowed_sites = allowed_sites_for(kit_document, command_document)
    if not host_is_on_sites(page_address, allowed_sites):
        stop(f"{page_address} isn't on the command's sites ({', '.join(allowed_sites)})")

    run_expression = run_expression_for(command_document, page_code, run_inputs)
    sync_playwright = require_playwright()
    successful_results = []
    with sync_playwright() as playwright:
        browser_context = launch_browser(playwright, arguments.browser, arguments.profile, arguments.headless)
        page = first_page(browser_context)
        for run_number in range(1, arguments.times + 1):
            run_label = f"run {run_number} of {arguments.times}" if arguments.times > 1 else "run"
            try:
                page.goto(page_address, wait_until="domcontentloaded", timeout=30_000)
            except Exception as navigation_error:
                note(f"{run_label}: couldn't open {page_address} ({str(navigation_error).splitlines()[0]})")
                continue
            if not host_is_on_sites(page.url, allowed_sites):
                note(f"{run_label}: the page went to {page.url}, which isn't on the command's sites (signed out? "
                     f"run --sign-in)")
                continue
            started_at = time.monotonic()
            try:
                result = evaluate_in_isolated_world(page, run_expression)
            except PageRunError as run_error:
                note(f"{run_label}: failed after {time.monotonic() - started_at:.1f} s: {run_error}")
                continue
            if not host_is_on_sites(page.url, allowed_sites):
                note(f"{run_label}: the page ended on {page.url}, off the command's sites: a host drops this result")
                continue
            result_json = json.dumps(result, ensure_ascii=False)
            if len(result_json) > MAXIMUM_RESULT_CHARACTERS:
                note(f"{run_label}: the result is {len(result_json)} characters as JSON; a host refuses over "
                     f"{MAXIMUM_RESULT_CHARACTERS}")
                continue
            note(f"{run_label}: finished in {time.monotonic() - started_at:.1f} s"
                 + ("" if result is not None else " but returned nothing (or something that isn't JSON)"))
            successful_results.append(result)
            print(json.dumps(result, indent=2, ensure_ascii=False))
            sys.stdout.flush()
        if arguments.keep_open and not arguments.headless:
            note("Left the browser open: close its window to finish.")
            from kit_browser import wait_until_closed
            wait_until_closed(browser_context)
        browser_context.close()
    if arguments.times > 1:
        note(f"{len(successful_results)} of {arguments.times} runs worked")
    return 0 if len(successful_results) == arguments.times else 1


def main() -> None:
    from kit_browser import add_browser_arguments

    argument_parser = argparse.ArgumentParser(description="Try a page command without a Kit Spec host.")
    argument_parser.add_argument("kit", help="the kit's slug (its folder in kits/)")
    argument_parser.add_argument("command", nargs="?", help="the command's slug (its folder in commands/)")
    argument_parser.add_argument("--input", action="append", default=[], metavar="NAME=VALUE", help="an input; repeat for more")
    argument_parser.add_argument("--run", action="store_true", help="run it in the kit-development browser and print the result")
    argument_parser.add_argument("--sign-in", action="store_true", help="open the kit's site in the kit-development browser to sign in")
    argument_parser.add_argument("--url", help="the page to run on (for a command without a page, or instead of it)")
    argument_parser.add_argument("--times", type=int, default=1, help="run it this many times in a row (hosts trust a command after 3)")
    argument_parser.add_argument("--allow", action="append", default=[], metavar="EFFECT",
                                 help="let --run do this effect on your real account (submit, publish, message…)")
    argument_parser.add_argument("--keep-open", action="store_true", help="with --run, leave the window open afterwards")
    argument_parser.add_argument("--print", action="store_true", help="write the DevTools snippet out instead of copying it")
    add_browser_arguments(argument_parser)
    arguments = argument_parser.parse_args()

    if arguments.sign_in:
        sign_in(arguments.kit, arguments)
        return
    if not arguments.command:
        argument_parser.error("say which command to try (or use --sign-in)")
    if arguments.times < 1:
        argument_parser.error("--times is at least 1")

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
        stop("Not running: this page code " + "; ".join(forbidden_findings) + ", which the Kit Spec forbids.")
    run_inputs = command_inputs(command_document, arguments.input)
    for review_finding in review_page_code_findings(page_code, set(command_document.get("effects", []))):
        note(f"review: this page code {review_finding}; read it before running it")

    if arguments.run:
        sys.exit(run_in_browser(arguments.kit, arguments.command, kit_document, command_document, page_code, run_inputs,
                                arguments))

    snippet = devtools_snippet_for(arguments.kit, arguments.command, kit_document, command_document, page_code, run_inputs)
    if arguments.print:
        sys.stdout.write(snippet)
        return
    if not copy_to_clipboard(snippet):
        stop("No clipboard tool found (pbcopy, wl-copy, xclip). Run again with --print and copy the output.")
    if command_document.get("page"):
        print(f"1. Open {page_address_with_inputs(command_document['page'], run_inputs)}")
    else:
        print(f"1. Open the page the command works on ({', '.join(allowed_sites_for(kit_document, command_document))}); "
              "it runs on whatever page is in front")
    print("2. Open DevTools › Console, paste (the snippet is on your clipboard) and press Return.")
    print("   Chrome may ask you to type \"allow pasting\" first.")
    print(f"It runs in your signed-in session with effects: {', '.join(command_document.get('effects', []))}. "
          "The result prints in the console.")


if __name__ == "__main__":
    main()
