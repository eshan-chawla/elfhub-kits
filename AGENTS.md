# Instructions for coding agents

This repo is **elfhub's official kit registry**. Each kit in `kits/<slug>/` is a
[Kit Spec](https://github.com/eshan-chawla/kits-spec) 0.1 kit: an Agent Skill (`SKILL.md`) plus `kit.json` and
`commands/<command-slug>/command.json` with its code. `scripts/build.py` checks the kits, builds `packages/*.kit` and
writes `index.json`, which elfhub (0.3.0 and later) reads from `main` once a day.

**Anything merged to `main` reaches every elfhub user within a day and runs as an official kit.** Never push to `main`
unless the user asked you to; propose changes on a branch.

## Writing a kit for a website

Start with [`docs/web-kits/`](docs/web-kits/README.md): [`session-playbook.md`](docs/web-kits/session-playbook.md)
takes a website kit from "which site and which jobs" to a pull request with this repo's tools,
[`patterns.md`](docs/web-kits/patterns.md) has tested code for the jobs page commands do, and
[`troubleshooting.md`](docs/web-kits/troubleshooting.md) maps every message the tools print to a fix.

## Where the spec is

The spec repo is usually cloned beside this one (`../kits-spec`); otherwise read it on GitHub at
https://github.com/eshan-chawla/kits-spec. Before writing or changing a kit, read, in order:

1. `spec/kit-spec.md`: the folder, `SKILL.md` rules, `kit.json`, `command.json`, kinds, inputs, effects.
2. `spec/page-runtime.md`: the `kit` object page code receives, and the rules page code must follow.
3. `guides/authoring.md`: command design, selectors that survive site changes, waiting and long lists, testing, and the
   checklist in §7.
4. The part of `guides/use-cases.md` that matches the job (jobs, legal, creators, a company's own site).
5. `skills/kit-author/SKILL.md`: the workflow to follow.

`kits/linkedin/` is a finished kit to copy from; `templates/minimal-kit/` in the spec repo is the starting point.

## Writing a kit

1. Agree with the user which jobs the kit does, on which sites or apps.
2. Plan commands split by effect: the consequential step is its own command (`fill-application` with `fill`, then
   `submit-application` with `submit`; never one command that fills and sends). Prefer `page` commands for websites.
3. Study the real pages (structure, how lists load, what changes) before writing code.
4. Write `kits/<slug>/SKILL.md` (`name` = the folder's name; a description that names the site and the jobs; a
   `## Commands` section listing every command by slug with its effects and how to do it by hand; safety notes),
   `kit.json` (every effect any command has) and each command's `command.json` and `run.js` / `run.sh` / `brief.md`.
5. Run the build (below) and fix everything it reports; explain each `review` line in your summary.
6. Test without a host (setup once: `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt -r
   requirements-browser.txt`; the user signs in once with `.venv/bin/python scripts/try-page.py <kit> --sign-in`):
   - **Look before writing:** `.venv/bin/python scripts/inspect-page.py --kit <kit> [--command <command>]` outlines the
     page (repeated items, buttons, fields, headings, test ids) with a selector for each; `--selector '<css>'` (repeat
     it) says how many elements a selector finds and shows samples. If it says the page went to a sign-in page, ask
     the user to run `--sign-in`.
   - **page:** `.venv/bin/python scripts/try-page.py <kit> <command> --run --input name=value` runs the command in the
     kit-development Chrome and prints its result as JSON (progress on standard error). Fix and run again until it's
     right, then `--times 3`. Never pass `--allow <effect>` (submit, upload, publish, message, purchase, delete, account)
     unless the user asked you to run that command on their real account in this conversation.
   - **terminal:** `python3 scripts/try-terminal.py <kit> <command> --input name=value --yes` runs `run.sh` as a host
     would and prints the result. Only run kits whose `run.sh` you've read.
   - **screen, agent:** need a host: elfhub 0.3.0 and later. For a Mac app, first look for a sturdier way in and write
     a terminal command when there is one: `sdef /Applications/<App>.app` (an AppleScript dictionary), a command-line
     tool in the app bundle, URL schemes (`CFBundleURLTypes` in its `Info.plist`), Shortcuts actions.
   Then test in elfhub when the user can. Try the edges from the authoring guide §4 (empty list, long list, signed
   out, slow network). Say plainly what you couldn't test.

   What `inspect-page` and `--run` read from a signed-in page (names, messages, subjects) reaches you and your model;
   keep to the pages the kit needs, and never copy that content into the kit.

## One product, several surfaces

A product with a website and a Mac app (WhatsApp Web and WhatsApp for Mac, say) is **one kit**: the jobs, the knowledge
and the safety notes are the same. `kit.json` lists both in `targets.sites` and `targets.apps`; each command names its
surface with `site` (page commands) or `app` (screen commands). Give a job's commands the same slug with the surface
added for the second one (`list-unread-chats`, `list-unread-chats-app`) and say in each description which surface it
needs. Publish the website's commands first and add the app's in a later version once they're tested in elfhub.

## Changing a kit

Edit its files, then **raise `version` in its `kit.json`** (patch for fixes, minor for new commands). The build refuses
changed files with the same version, because elfhub updates only when the version goes up. Keep each command's slug
unless it now does a different job: elfhub matches commands by slug across versions.

## Building and checking

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt   # once
.venv/bin/python scripts/build.py           # check, build new packages, write index.json
.venv/bin/python scripts/build.py --check   # change nothing; what CI runs
```

Commit the kit folder, its new package and `index.json` together.

## Rules

- Never edit `packages/` or `index.json` by hand, and never delete or rewrite a published package.
- Never put the user's personal data, accounts, cookies, keys or local paths into a kit. Inputs never ask for
  passwords, one-time codes, card numbers or API keys.
- Page code never reaches the network, runs text as code, reads cookies or reads password, one-time-code or card fields.
- Declare every effect a command has. A command that sends, posts, buys, deletes or changes account settings must say
  so (`message`, `publish`, `purchase`, `delete`, `account`), and is its own command.
- Respect the site's terms: read what the user could read themselves, at a human pace; never solve CAPTCHAs or sign in
  for the user.
- `schemas/` is a copy of the spec's; change the spec first, then copy the schemas here.
- Don't add AI attribution (`Co-Authored-By` trailers, "Generated with…") to commits or pull requests here.

## Repo map

| Path | Contents |
|------|----------|
| `kits/<slug>/` | The kits' source: what people write and review |
| `packages/` | Built packages, `<slug>-<version>.kit`, never rewritten |
| `index.json` | The registry elfhub reads (Kit Spec `kit-registry` format), written by the build |
| `docs/web-kits/` | Playbook, code patterns and troubleshooting for website kits |
| `scripts/build.py` | The check and build |
| `scripts/try-page.py`, `scripts/try-terminal.py` | Try a page or terminal command without a host |
| `scripts/page-stand-in.js` | The stand-in `kit` object try-page uses; keep it in line with the spec's page runtime |
| `scripts/inspect-page.py`, `scripts/page-outline.js` | The page outline and selector tester (reads only) |
| `scripts/kit_browser.py` | The kit-development Chrome both browser tools drive (profile in `~/.kit-dev`) |
| `scripts/kit_common.py` | Rules and input handling the scripts share |
| `schemas/` | Kit Spec 0.1 JSON Schemas (copied from the spec) |
| `.github/workflows/check.yml` | CI: `build.py --check` on every push and pull request |
