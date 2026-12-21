"""The browser that scripts/try-page.py --run and scripts/inspect-page.py drive. Needs: pip install -r requirements-browser.txt

It is a real Chrome (your installed Google Chrome, or Playwright's Chromium with --browser chromium) with a profile of
its own for kit development, kept in ~/.kit-dev/<browser>-profile: never your everyday profile. Sign in to the sites
you're writing kits for once, with scripts/try-page.py --sign-in <url>; the profile keeps you signed in.

Code runs in an isolated world (Chrome DevTools Protocol Page.createIsolatedWorld), as a Kit Spec host runs page code:
it shares the page's document but not its scripts' variables.
"""

from __future__ import annotations

import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit

PROFILES_FOLDER = Path.home() / ".kit-dev"
ISOLATED_WORLD_NAME = "kit-spec-dev"


class PageRunError(Exception):
    """The page code threw, the page moved away during the run, or the browser couldn't run it."""


def require_playwright():
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        sys.exit(
            "This needs Playwright. Install it with:\n"
            "  python3 -m venv .venv && .venv/bin/pip install -r requirements-browser.txt\n"
            "then run the script with .venv/bin/python. It uses your installed Google Chrome; for Playwright's own\n"
            "Chromium instead, also run .venv/bin/playwright install chromium and pass --browser chromium."
        )
    return sync_playwright


def add_browser_arguments(argument_parser) -> None:
    argument_parser.add_argument("--browser", choices=["chrome", "chromium"], default="chrome",
                                 help="your installed Google Chrome (default) or Playwright's Chromium")
    argument_parser.add_argument("--profile", type=Path, default=None,
                                 help="the kit-development profile folder (default ~/.kit-dev/<browser>-profile)")
    argument_parser.add_argument("--headless", action="store_true", help="don't show the browser window")


def profile_folder_for(browser_choice: str, profile_argument: Path | None) -> Path:
    profile_folder = profile_argument or (PROFILES_FOLDER / f"{browser_choice}-profile")
    profile_folder.mkdir(parents=True, exist_ok=True)
    return profile_folder


def launch_browser(playwright, browser_choice: str, profile_argument: Path | None, headless: bool):
    """A persistent context on the kit-development profile. The same options every time, so a sign-in made in one
    session is read in the next. The profile keeps the system keychain (Playwright's mock keychain is turned off), so
    a sign-in made in a plain Chrome window (scripts/try-page.py --sign-in) is readable here too."""
    profile_folder = profile_folder_for(browser_choice, profile_argument)
    try:
        return playwright.chromium.launch_persistent_context(
            user_data_dir=str(profile_folder),
            channel="chrome" if browser_choice == "chrome" else None,
            headless=headless,
            viewport=None,
            chromium_sandbox=True,  # keeps Playwright from adding --no-sandbox, which Chrome warns about
            ignore_default_args=["--password-store=basic", "--use-mock-keychain"],
            args=["--no-first-run", "--no-default-browser-check"],
        )
    except Exception as launch_error:  # Playwright raises its own Error type
        message = str(launch_error).splitlines()[0]
        if "ProcessSingleton" in str(launch_error) or "SingletonLock" in str(launch_error):
            message = f"the profile {profile_folder} is open in another window: close that window first"
        elif browser_choice == "chromium":
            message += " (run .venv/bin/playwright install chromium first)"
        sys.exit(f"Couldn't start the browser: {message}")


def plain_chrome_is_running(profile_folder: Path) -> bool:
    """True while a Chrome window opened by hand on this profile folder is still open."""
    marker = f"--user-data-dir={profile_folder}"
    running_processes = subprocess.run(["ps", "-axo", "command"], capture_output=True, text=True).stdout
    return any(marker in line and "--type=" not in line for line in running_processes.splitlines())


def open_browser_for_sign_in(profile_folder: Path, address: str, browser_choice: str = "chrome") -> None:
    """Opens the kit-development profile in a plain Chrome window, not driven by Playwright, and waits until it is
    closed. Some sites (Google's sign-in, for one) refuse to sign in a browser automation tools launched; a window
    opened by hand signs in normally, and the profile keeps the session for launch_browser afterwards."""
    if browser_choice != "chrome":
        sys.exit("--sign-in by hand needs --browser chrome: sites like Google refuse sign-in in Playwright's Chromium.")
    if sys.platform != "darwin":
        sys.exit(
            f"Signing in by hand is written for macOS here. Open Chrome yourself with --user-data-dir={profile_folder}, "
            f"sign in at {address}, and close it."
        )
    subprocess.run(
        [
            "open", "-na", "Google Chrome", "--args",
            f"--user-data-dir={profile_folder}", "--no-first-run", "--no-default-browser-check", address,
        ],
        check=False,
    )
    start_deadline = time.monotonic() + 30
    while time.monotonic() < start_deadline and not plain_chrome_is_running(profile_folder):
        time.sleep(0.5)
    while plain_chrome_is_running(profile_folder):
        time.sleep(1)


def first_page(browser_context):
    return browser_context.pages[0] if browser_context.pages else browser_context.new_page()


def host_is_on_sites(page_address: str, allowed_sites: list[str]) -> bool:
    page_host = (urlsplit(page_address).hostname or "").lower().removeprefix("www.")
    for allowed_site in allowed_sites:
        normalized_site = allowed_site.lower().removeprefix("www.")
        if page_host == normalized_site or page_host.endswith("." + normalized_site):
            return True
    return False


def evaluate_in_isolated_world(page, expression: str):
    """Runs the expression (a promise is awaited) in a fresh isolated world of the page's main frame; returns its
    JSON value, or raises PageRunError with the code's own message."""
    devtools_session = page.context.new_cdp_session(page)
    try:
        frame_tree = devtools_session.send("Page.getFrameTree")
        isolated_world = devtools_session.send(
            "Page.createIsolatedWorld",
            {"frameId": frame_tree["frameTree"]["frame"]["id"], "worldName": ISOLATED_WORLD_NAME},
        )
        evaluation = devtools_session.send(
            "Runtime.evaluate",
            {
                "expression": expression,
                "contextId": isolated_world["executionContextId"],
                "awaitPromise": True,
                "returnByValue": True,
            },
        )
    except Exception as protocol_error:
        if "context" in str(protocol_error).lower() or "navigat" in str(protocol_error).lower():
            raise PageRunError("the page moved to another address during the run") from protocol_error
        raise PageRunError(f"the browser couldn't run the code ({str(protocol_error).splitlines()[0]})") from protocol_error
    finally:
        try:
            devtools_session.detach()
        except Exception:
            pass
    exception_details = evaluation.get("exceptionDetails")
    if exception_details:
        thrown = exception_details.get("exception", {})
        thrown_message = thrown.get("description") or exception_details.get("text") or "it threw"
        raise PageRunError(thrown_message.splitlines()[0].removeprefix("Error: "))
    return evaluation.get("result", {}).get("value")


def wait_until_closed(browser_context) -> None:
    """Waits until the user closes every window of the browser."""
    while browser_context.pages:
        try:
            browser_context.pages[0].wait_for_event("close", timeout=0)
        except Exception:
            break
