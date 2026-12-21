#!/usr/bin/env python3
"""Outline a page's structure for writing a page command: lists, buttons, fields, headings, test ids, and a selector
to use for each. Try your own selectors on the live page with --selector.

    python3 scripts/inspect-page.py <address> [--selector '<css>' ...] [--wait-for '<css>'] [--json]
    python3 scripts/inspect-page.py --kit <kit> [--command <command>] ...   (opens the command's page, or the kit's site)

It opens the page in the kit-development browser (your installed Chrome with a profile of its own, ~/.kit-dev; sign
in once with scripts/try-page.py <kit> --sign-in) and reads it from an isolated world. It only reads: it never clicks,
types or reads a field's value. Text is cut short and email addresses and long numbers are masked, but the outline of
a signed-in page still shows what the page shows. Needs: pip install -r requirements-browser.txt
"""

from __future__ import annotations

import argparse
import json
import sys
import time

from kit_browser import (
    PageRunError,
    add_browser_arguments,
    evaluate_in_isolated_world,
    first_page,
    launch_browser,
    require_playwright,
)
from kit_common import REPOSITORY_FOLDER, load_kit_and_command, load_kit_document, stop

OUTLINE_SCRIPT_FILE = REPOSITORY_FOLDER / "scripts" / "page-outline.js"


def address_to_inspect(arguments) -> str:
    if arguments.address:
        if not arguments.address.startswith(("https://", "http://")):
            stop("Give a full address, starting with https://")
        return arguments.address
    if not arguments.kit:
        stop("Give an address, or --kit <kit> to open its site")
    if arguments.command:
        _, command_document, _ = load_kit_and_command(arguments.kit, arguments.command)
        if command_document.get("page") and "{" not in command_document["page"]:
            return command_document["page"]
    kit_sites = load_kit_document(arguments.kit).get("targets", {}).get("sites", [])
    if not kit_sites:
        stop(f"kits/{arguments.kit} lists no sites; give an address")
    return f"https://{kit_sites[0]}/"


def print_outline(outline: dict) -> None:
    def shadow_note(entry: dict) -> str:
        return "  (in a shadow root)" if entry.get("inShadowRoot") else ""

    def left_note(section_name: str) -> str:
        left_count = outline.get(section_name + "Left")
        return f"  … and {left_count} more" if left_count else ""

    print(f"{outline['title']}\n{outline['address']}\n")
    if outline["selectorTests"]:
        print("Your selectors")
        for selector_test in outline["selectorTests"]:
            if "error" in selector_test:
                print(f"  {selector_test['selector']}: {selector_test['error']}")
                continue
            print(f"  {selector_test['selector']}: {selector_test['count']} match(es), {selector_test['shown']} shown")
            for sample in selector_test["samples"]:
                print(f"      “{sample}”")
        print()
    print("Lists (repeated items)" + left_note("repeatedItems"))
    for list_entry in outline["repeatedItems"] or [{"none": True}]:
        if list_entry.get("none"):
            print("  none found")
            break
        print(f"  {list_entry['count']} × {list_entry['itemSelector']}{shadow_note(list_entry)}")
        for sample in list_entry["samples"]:
            print(f"      “{sample}”")
    print("\nButtons" + left_note("buttons"))
    for button in outline["buttons"]:
        print(f"  “{button['name']}”  {button['selector']}{'  (disabled)' if button['disabled'] else ''}{shadow_note(button)}")
    print("\nFields" + left_note("fields"))
    for field in outline["fields"]:
        details = ", ".join(detail for detail in [
            f"autocomplete {field['autocomplete']}" if field.get("autocomplete") else "",
            "required" if field.get("required") else "",
            "SECRET: never read or fill it" if field.get("secret") else "",
        ] if detail)
        print(f"  {field['kind']} “{field['name']}”  {field['selector']}{'  (' + details + ')' if details else ''}"
              f"{shadow_note(field)}")
    print("\nHeadings" + left_note("headings"))
    for heading in outline["headings"]:
        print(f"  h{heading['level']} “{heading['text']}”  {heading['selector']}")
    print("\nLandmarks" + left_note("landmarks"))
    for landmark in outline["landmarks"]:
        print(f"  {landmark['kind']}{' “' + landmark['name'] + '”' if landmark['name'] else ''}  {landmark['selector']}"
              f"{shadow_note(landmark)}")
    print("\nTest ids (stable hooks sites put in for their own tests)")
    print("  " + (", ".join(f"{entry['testId']} ×{entry['count']}" for entry in outline["testIds"]) or "none"))
    print(f"\nLinks: {outline['links']['count']}")
    for link in outline["links"]["samples"]:
        print(f"  “{link['text']}”  {link['path']}")
    if outline["frames"]:
        print(f"\nFrames (page code doesn't reach into them): {', '.join(outline['frames'])}")
    print(f"\nShadow roots: {outline['shadowRoots']}")


def main() -> None:
    argument_parser = argparse.ArgumentParser(description="Outline a page's structure for writing a page command.")
    argument_parser.add_argument("address", nargs="?", help="the page to outline")
    argument_parser.add_argument("--kit", help="open this kit's site (or --command's page) instead of an address")
    argument_parser.add_argument("--command", help="with --kit: open this command's page")
    argument_parser.add_argument("--selector", action="append", default=[], help="a CSS selector to try; repeat for more")
    argument_parser.add_argument("--wait-for", help="wait until this selector matches before reading the page")
    argument_parser.add_argument("--settle", type=float, default=2.0, help="seconds to let the page render (default 2)")
    argument_parser.add_argument("--json", action="store_true", help="print the outline as JSON")
    add_browser_arguments(argument_parser)
    arguments = argument_parser.parse_args()

    page_address = address_to_inspect(arguments)
    outline_expression = (
        "(" + OUTLINE_SCRIPT_FILE.read_text(encoding="utf-8") + ")(" + json.dumps(arguments.selector) + ")"
    )
    sync_playwright = require_playwright()
    with sync_playwright() as playwright:
        browser_context = launch_browser(playwright, arguments.browser, arguments.profile, arguments.headless)
        page = first_page(browser_context)
        try:
            page.goto(page_address, wait_until="domcontentloaded", timeout=30_000)
            if arguments.wait_for:
                page.wait_for_selector(arguments.wait_for, timeout=20_000)
            time.sleep(arguments.settle)
            outline = evaluate_in_isolated_world(page, outline_expression)
        except PageRunError as reading_error:
            browser_context.close()
            sys.exit(f"Couldn't read the page: {reading_error}")
        except Exception as navigation_error:
            browser_context.close()
            sys.exit(f"Couldn't open {page_address}: {str(navigation_error).splitlines()[0]}")
        landed_address = page.url
        browser_context.close()
    if landed_address.split("#")[0].rstrip("/") != page_address.split("#")[0].rstrip("/"):
        print(f"Note: the page went on to {landed_address}. If that's a sign-in page, sign in once with "
              "scripts/try-page.py <kit> --sign-in, then inspect again.\n", file=sys.stderr)
    if arguments.json:
        print(json.dumps(outline, indent=2, ensure_ascii=False))
    else:
        print_outline(outline)


if __name__ == "__main__":
    main()
