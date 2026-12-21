# Writing kits for websites

Everything a session needs to write, test and propose a kit for a website in this repo, without elfhub. Read these in
order the first time; later, jump to what you need.

| File | Read it when |
|------|--------------|
| [`session-playbook.md`](session-playbook.md) | Starting a kit: the steps from "which site and which jobs" to a pull request, with the exact commands, and prompts to start a new session with |
| [`patterns.md`](patterns.md) | Writing `run.js`: code for the jobs most page commands do (read a list, search, read a detail page, fill a form, a step that sends), and the traps (pages that navigate, virtual lists, frames) |
| [`troubleshooting.md`](troubleshooting.md) | A run fails or returns the wrong thing: every message the tools print, what causes it and what to change |

The rules themselves are in the [Kit Spec](https://github.com/eshan-chawla/kits-spec) (cloned beside this repo as
`../kits-spec`): `spec/kit-spec.md` for the files, `spec/page-runtime.md` for the `kit` object and what page code may
not do, `guides/authoring.md` for selectors, waiting and the checklist. These files don't repeat them.

## The tools, in one place

```bash
# once
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt -r requirements-browser.txt
.venv/bin/python scripts/try-page.py <kit> --sign-in                       # sign in to the site, close the window

# look
.venv/bin/python scripts/inspect-page.py --kit <kit> [--command <command>]   # outline: lists, buttons, fields, selectors
.venv/bin/python scripts/inspect-page.py <address> --selector '<css>'        # how many does this find, and which?

# run
.venv/bin/python scripts/try-page.py <kit> <command> --run --input name=value
.venv/bin/python scripts/try-page.py <kit> <command> --run --times 3

# check and build
.venv/bin/python scripts/build.py
```

The browser is your installed Chrome with its own profile in `~/.kit-dev` (never your everyday profile). Results print
as JSON on standard output; progress and errors on standard error.
