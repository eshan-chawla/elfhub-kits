# Troubleshooting page commands

What the tools print, what it means, and what to change. Messages from `try-page.py --run` start with `run:` (or
`run 2 of 3:`); the build's start with `ERROR` or `review`.

## try-page.py --run

| Message | Cause | Fix |
|---------|-------|-----|
| `This needs Playwright` | The browser tools aren't installed in the Python you ran | `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt -r requirements-browser.txt`, then run with `.venv/bin/python` |
| `Couldn't start the browser: the profile … is open in another window` | A window from `--sign-in`, `--keep-open` or another run is still open on the kit-development profile | Close that window (or quit the Chrome it belongs to) and run again |
| `Couldn't start the browser: …` (other) | Google Chrome isn't installed where Playwright looks | Install Chrome, or `.venv/bin/playwright install chromium` and pass `--browser chromium` |
| `… isn't on the command's sites` | `--url` (or the command's `page`) is on a host that isn't in `targets.sites` (or the command's `site`) | Fix the address, or add the host to `kit.json` if the kit really works there |
| `the page went to …, which isn't on the command's sites (signed out? run --sign-in)` | The site redirected, usually to its sign-in page on another host | `try-page.py <kit> --sign-in`, sign in, close the window, run again |
| `needs an input you didn't give` | The `page` address has a `{placeholder}` with no value | Pass `--input name=value`, or give that input a `default` in `inputSchema` |
| `This command has no input …` / `Give the required input(s)…` | `--input` names don't match `inputSchema` | Use the names in `inputSchema.properties`; the message lists them |
| `has effects that act on your real account: …` | The command submits, uploads, publishes, messages, buys, deletes or changes an account | Run it only if the user asked for this run: add `--allow <effect>` for each |
| `Not running: this page code …` | The code does something the Kit Spec forbids (network, eval, cookies, decoding) | Remove it: read what's on the page instead (see `patterns.md`, "Things page code can't do") |
| `run: failed after N s: <selector> didn't appear` | `kit.waitFor` never matched | Check the selector with `inspect-page.py <address> --selector '<css>'`; the page may need sign-in, may show a different layout for this input, or may take longer (`kit.waitFor(selector, 20000)`) |
| `run: failed after N s: timed out after N s` | The whole command ran past `timeoutSeconds` | Raise `timeoutSeconds` in `command.json` (at most 300), or load less (pass `{ total }` to `loadAll`) |
| `run: failed after N s: <your message>` | Your code threw | That's the message the user sees: make sure it says what went wrong in their terms |
| `run: failed …: the page moved to another address during the run` | Something loaded a new document mid-run: your click on a link or submit, or the site redirecting | Don't click what loads a new page; see `patterns.md`, "Pages that load a new document" |
| `run: failed …: X is not defined` / `Cannot read properties of null` | A plain bug, often an element that isn't there | Guard optional elements: `kit.text(card.querySelector(…))` returns `""` for a missing one |
| `finished … but returned nothing (or something that isn't JSON)` | No `return`, or it returned elements or functions | `return` plain values: strings, numbers, arrays, objects |
| `the result is N characters as JSON; a host refuses over 64000` | The result is too big | Return fewer fields per item, or fewer items with a `note` |
| `the page ended on …, off the command's sites` | The page left the kit's sites while the code ran | A host drops such results: find what navigated away |
| `N of 3 runs worked` | It works only sometimes | Usually waiting: something read before it loaded. Wait for the exact element you read next, not a fixed time |

## Wrong results (no error)

| What you see | Likely cause | Fix |
|--------------|--------------|-----|
| Fewer items than the page shows | The list loads more on scroll or "Show more", and `loadAll` didn't trigger it | Pass `{ moreButton: '<selector>' }` or `{ container: '<selector>' }`; check the item selector finds every item with `inspect-page --selector` |
| The count stays small however long the list | A virtual list: the site keeps only rows on screen in the page | Collect as you scroll (`patterns.md`, "Lists that drop items as you scroll") |
| Every item has the same field value | The code read the field from the page (`kit.find`) instead of from the item | Read inside the item: `card.querySelector(…)` |
| Items appear twice | The site renders some items twice while loading | De-duplicate by link or id |
| Empty fields for some items | Those items use a different layout (a promoted item, a group header) | Skip items without the key field, or handle the second layout |
| Relative links (`/jobs/12`) | `getAttribute("href")` returns what the page wrote | `new URL(link.getAttribute("href"), location.origin).href` |
| A filled field shows the value but the site ignores it | The site's framework didn't see the change | Use the `setFieldValue` helper in `patterns.md` (it fires `input` and `change`) |
| Works with a window, fails with `--headless` | The site behaves differently in a headless browser | Don't use `--headless` for that site |
| Works here, fails in elfhub | The stand-in `kit` object is simpler than elfhub's (no item count next to lists, no file attaching); elfhub runs the page in a background tab | Note it in the pull request and test in elfhub; tell the maintainer what differs |

## inspect-page.py

| What you see | Fix |
|--------------|-----|
| `Note: the page went on to …` (a sign-in page) | `try-page.py <kit> --sign-in`, then inspect again |
| No repeated items found, but the page has a list | The list hadn't rendered yet: `--wait-for '<a selector inside the list>'`, or `--settle 5` |
| A selector finds 0 but you see the elements | They're inside a frame from another origin (listed under "Frames"), which page code can't reach; or they appear only after an action |
| Suggested selectors look like `div.x9f3k` | The site has no stable hooks there. Look for `data-testid`, `aria-label`, `role`, `name` or label text nearby, and select relative to it |

## build.py

| Message | Fix |
|---------|-----|
| `its files changed but its version didn't` | Raise `version` in `kit.json`. A published package is never rewritten |
| `has effects kit.json doesn't list: …` | Add them to `kit.json`'s `effects` |
| `its Commands section doesn't list …` | Add the command to `SKILL.md`'s `## Commands` section |
| `name must be the folder's name` | Make `SKILL.md`'s `name` the folder's name (the kit's slug) |
| `its page … isn't on the kit's sites` | Fix the `page` address or `targets.sites` |
| `review … touches a password, one-time-code or card field` | Fine if the code only skips such fields (say so in the pull request); never read or fill them |
| `review … goes to another address` | Fine only if that's the command's job and its effects say `navigate`; prefer the command's `page` |
