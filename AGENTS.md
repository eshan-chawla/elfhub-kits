# Instructions for coding agents

This repo is **elfhub's official kit registry**. Each kit in `kits/<slug>/` is a
[Kit Spec](https://github.com/eshan-chawla/kits-spec) 0.1 kit: an Agent Skill (`SKILL.md`) plus `kit.json` and
`commands/<command-slug>/command.json` with its code. `scripts/build.py` checks the kits, builds `packages/*.kit` and
writes `index.json`, which elfhub (0.3.0 and later) reads from `main` once a day.

**Anything merged to `main` reaches every elfhub user within a day and runs as an official kit.** Never push to `main`
unless the user asked you to; propose changes on a branch.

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
6. Test without a host:
   - **page:** `python3 scripts/try-page.py <kit> <command> --input name=value` copies a DevTools snippet (stand-in
     `kit` object + `run.js` + inputs) and prints the page to open. You can't paste into the user's browser yourself:
     give them the command and ask them to paste the snippet into DevTools › Console on that page and send you the
     printed result. Use `--print` to see the snippet.
   - **terminal:** `python3 scripts/try-terminal.py <kit> <command> --input name=value --yes` runs `run.sh` as a host
     would and prints the result. Only run kits whose `run.sh` you've read.
   - **screen, agent:** need a host (elfhub 0.3.0 and later).
   Then test in elfhub when the user can. Try the edges from the authoring guide §4 (empty list, long list, signed
   out, slow network). Say plainly what you couldn't test.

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
| `scripts/build.py` | The check and build |
| `scripts/try-page.py`, `scripts/try-terminal.py` | Try a page or terminal command without a host |
| `scripts/page-stand-in.js` | The stand-in `kit` object try-page uses; keep it in line with the spec's page runtime |
| `scripts/kit_common.py` | Rules and input handling the scripts share |
| `schemas/` | Kit Spec 0.1 JSON Schemas (copied from the spec) |
| `.github/workflows/check.yml` | CI: `build.py --check` on every push and pull request |
