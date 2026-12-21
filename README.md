# elfhub kits

The official kits for [elfhub](https://github.com/eshan-chawla/elfhub-mac). A kit is a set of commands for one website or
app (LinkedIn, GitHub, Blender…) that elfhub's Elfs run without redoing the work step by step.

The kits are written in the open **[Kit Spec](https://github.com/eshan-chawla/kits-spec)**: each one is an
[Agent Skill](https://agentskills.io) (`SKILL.md`) plus a `kit.json` and its commands. Any app that runs Kit Spec kits
can use them, and any agent that reads skills can follow their instructions.

> **elfhub versions:** this registry is in the Kit Spec format from elfhub 0.3.0 on. elfhub 0.2.0 reads only its older
> format, so it no longer gets kit updates from here; the kits it already has keep working.

## What's here

| Path | What it is |
|------|------------|
| `kits/<slug>/` | **The kits, as plain files.** Write, review and change kits here. |
| `packages/<slug>-<version>.kit` | Built from `kits/` by the build, one per version, never edited or rewritten. This is what elfhub downloads. |
| `index.json` | The registry elfhub reads: every kit's current package with its size and SHA-256. Written by the build. |
| `scripts/build.py` | Checks every kit, builds missing packages and writes `index.json`. |
| `scripts/try-page.py`, `scripts/try-terminal.py` | Try a page or terminal command without elfhub (`page-stand-in.js` is the stand-in `kit` object). |
| `schemas/` | The Kit Spec 0.1 JSON Schemas, copied from the spec (commit `3694f7f`). |
| `.github/workflows/check.yml` | Runs the check on every push and pull request. |
| `AGENTS.md` | Instructions for coding agents writing kits here (`CLAUDE.md` points to it). |

## Writing or changing a kit

1. Read the spec's [authoring guide](https://github.com/eshan-chawla/kits-spec/blob/main/guides/authoring.md). Copy the
   spec's [minimal kit](https://github.com/eshan-chawla/kits-spec/tree/main/templates/minimal-kit), or an existing kit
   here, to `kits/<slug>/`.
2. To change a kit, edit its files and **raise `version` in its `kit.json`**. elfhub updates a kit only when its version
   goes up, and the build refuses a kit whose files changed while its version didn't.
3. Try each command without elfhub (standard Python, no setup):

   ```bash
   python3 scripts/try-page.py <kit> <command> --input name=value        # page commands
   python3 scripts/try-terminal.py <kit> <command> --input name=value    # terminal commands
   ```

   `try-page.py` puts a stand-in for the host's `kit` object, the command's `run.js` and your inputs into one snippet on
   your clipboard and says which page to open: paste it into DevTools › Console there, signed in if the site needs it,
   and the result prints in the console. It runs only on the kit's sites and refuses code the Kit Spec forbids.
   `try-terminal.py` runs `run.sh` as a host would (an empty scratch folder, only `KIT_INPUT_*` and a few basic
   variables, stopped at the timeout) and shows the result. Screen and agent commands need a host such as elfhub. A
   command that works here can still fail in a host, so run it in one before publishing.
4. Build:

   ```bash
   python3 -m venv .venv && .venv/bin/pip install -r requirements.txt   # once
   .venv/bin/python scripts/build.py
   ```

   It checks every kit against the Kit Spec (schemas, names, effects, the page-code rules) and stops on any problem.
   Then it builds `packages/<slug>-<version>.kit` for each new version and rewrites `index.json`. Lines starting with
   `review` aren't errors: they point a reviewer at code that needs a careful look.
5. Commit the kit folder, its new package and `index.json` together. `.venv/bin/python scripts/build.py --check`
   changes nothing and says whether everything matches; CI runs it.

## Proposing a kit

Open a pull request that adds or changes `kits/<slug>/`, with its package and `index.json` from the build. The review
is the pull request's diff: every file of the kit is plain text there. The check on the pull request proves the package
holds exactly those files.

Everything in a kit becomes public: make sure it carries no personal data, accounts, keys or local paths.

## For the maintainer: reviewing and publishing

**Whatever is on `main` reaches every elfhub (0.3.0 and later) within a day.** Kits aren't signed: being here is what
makes a kit official. An official kit runs without the check elfhub gives other kits, and Elfs leave it as published.
So:

1. Read every file of the kit in the pull request. Look for anything that isn't what its descriptions say, reaches the
   network, touches more than its site or app, or has effects its `kit.json` doesn't declare. Read the build's
   `review` lines.
2. Try it (`scripts/try-page.py`, `scripts/try-terminal.py`; read `run.sh` first, since it runs as you), and run it in
   elfhub before merging.
3. Merge only when the check is green. Keep two-factor authentication on for this account, and don't give others
   write access lightly.

To take a kit back, delete its folder from `kits/` and build: it leaves `index.json`, so elfhub stops offering it.
Copies already added stay on users' Macs until they delete them, so publish a fixed version rather than removing one
that misbehaves. Packages of earlier versions stay in `packages/` so they remain downloadable.

The kits that come with elfhub itself (Chrome, which loads elfhub's browser extension) are never here: they're part of
the app and change only with elfhub's own releases.

## License

The kits here are under the MIT License (see `LICENSE`). Proposing a kit means you agree to its being shared under it.
elfhub itself is a separate project under AGPL-3.0.
