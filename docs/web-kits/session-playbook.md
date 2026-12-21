# Session playbook: a website kit from start to pull request

For a coding agent (or a person) writing a kit for a website in this repo. Each step says what to do, the command to
run, and what to tell the user. Work on a branch; never push to `main` unless the user asks.

## 0. Starting a session

Open the session in the folder that holds both repos (`elfhub-mac-kits/`), so `elfhub-kits/` and `kits-spec/` are both
in reach. Prompts that work well:

> Write a kit in elfhub-kits for **<site>** that can **<jobs, in the user's words>**. Follow elfhub-kits/AGENTS.md and
> docs/web-kits/. Test every command with try-page --run before you call it done.

> Add a command to the **<kit>** kit in elfhub-kits that **<job>**. Raise the kit's version.

> The **<kit>/<command>** command in elfhub-kits returns **<what's wrong>** on **<page>**. Find out why with
> inspect-page and try-page --run, fix it and raise the version.

## 1. Agree what the kit does

Settle with the user, before any code:

- **The site(s)**: the exact hosts (`www.example.com`, `jobs.example.com`). These become `targets.sites`; page code
  runs only there.
- **The jobs**, in their words ("see who wants to connect", "find remote roles", "draft a reply"). One job is one
  command, or two when the job has a consequential step (below).
- **What it must never do** on its own: send, post, apply, buy, delete. Those are their own commands with their own
  effect, and elfhub asks the user before each run.
- **Whether a kit already exists** in `kits/` for the site. If it does, add commands to it (and raise its version)
  rather than making a second kit. A product with a website and an app is one kit (see `AGENTS.md`).

## 2. Plan the commands

Write the plan down for the user as a short table before writing code:

| Command | Kind | Effects | Inputs | Returns |
|---------|------|---------|--------|---------|
| `list-open-roles` | page | read, navigate | `query`, `location` | `{ count, roles: [{ title, team, location, link }], note? }` |
| `fill-application` | page | fill | `full-name`, `email`, `phone` | `{ filled: [...], leftForTheUser: [...] }` |
| `submit-application` | page | submit | none | `{ submitted: true, confirmation }` |

- Slugs are lowercase words with hyphens, verb first (`list-…`, `read-…`, `search-…`, `fill-…`, `submit-…`).
- `effects`: `read` (only reads), `navigate` (opens its page, scrolls), `fill` (types, chooses, without sending), then
  one command per consequential effect: `submit`, `upload`, `publish`, `message`, `purchase`, `delete`, `account`.
- Inputs are what a person would say ("query", "location"), never selectors or page numbers.
- If the job's page has an address the inputs can build (`https://www.example.com/jobs?q={query}`), use it as the
  command's `page`: the host opens it before running the code. Inputs are URL-encoded into it.

## 3. Look at the real pages

Ask the user to sign in once if the site needs it:

```bash
.venv/bin/python scripts/try-page.py <kit> --sign-in
```

(For a new kit, write `kits/<slug>/kit.json` with its `targets.sites` first; `--sign-in` opens the first site.)

Then outline each page a command works on:

```bash
.venv/bin/python scripts/inspect-page.py https://www.example.com/jobs?q=designer
```

Read the outline for: the **repeated items** (the list you'll read, with a suggested item selector), **buttons** (is
there a "Show more"?), **fields** (labels and selectors for a form; secret fields are marked and never touched),
**test ids** (the most stable hooks a site has), **frames** (page code can't reach inside them), and **shadow roots**.

Then test the selectors you plan to use, on the live page:

```bash
.venv/bin/python scripts/inspect-page.py https://www.example.com/jobs?q=designer \
  --selector '[data-testid="job-card"]' --selector '[data-testid="job-card"] h3'
```

A good item selector finds exactly the items you see, no more; a good field selector finds one element inside the
item. If the note says the page went to a sign-in page, ask the user to run `--sign-in`.

## 4. Write the files

Copy `kits/linkedin/` (or the spec's `templates/minimal-kit/`) to `kits/<slug>/`, then:

- **`kit.json`**: `kitSpec: "0.1"`, `name`, `version: "1.0.0"`, `description`, `targets.sites`, `effects` (every
  effect any command has), `publisher` (`{ "name": "elfhub", "url": "https://github.com/eshan-chawla/elfhub-kits" }`
  for official kits), `license: "MIT"`, `repository`, `categories`, `requires.kinds: ["page"]`.
- **`SKILL.md`**: frontmatter `name` = the folder name, a `description` naming the site and the jobs ("Use when the
  user wants to…"), `license: MIT`, `compatibility`, `metadata: { kit-spec: "0.1" }`. Body: what the kit does; a
  `## Commands` section listing every command by slug with its effects and how to do the job by hand; notes about the
  site; what to always leave to the user.
- **`commands/<command>/command.json`**: `name`, `description` (what it does and when to use it), `kind: "page"`,
  `effects`, `page` (when it has one), `inputSchema` (a `description` for every input), `outputSchema`, `doneWhen`,
  `timeoutSeconds` (raise it for long lists; at most 300).
- **`commands/<command>/run.js`**: see [`patterns.md`](patterns.md).

## 5. Run, read, fix

```bash
.venv/bin/python scripts/try-page.py <kit> <command> --run --input query=designer
```

The result prints as JSON. Check it against the page yourself: the count matches what the page shows, every field is
filled from the right item, links are absolute, nothing from another item leaks in. When something is wrong, see
[`troubleshooting.md`](troubleshooting.md), fix, and run again.

Then the edges, each once: an input with no results, a long list (more than one screen), a different input, and the
page signed out if the user is willing (the command should fail with a clear message, not return an empty list).

When it's right, three in a row:

```bash
.venv/bin/python scripts/try-page.py <kit> <command> --run --input query=designer --times 3
```

**Commands with consequential effects** (`submit`, `upload`, `publish`, `message`, `purchase`, `delete`, `account`)
act on the user's real account. Don't run them unless the user asks you to in this conversation, for one specific run;
then `--allow <effect>`. Otherwise test everything up to the final click, and tell the user that step is untested.

## 6. Build and check

```bash
.venv/bin/python scripts/build.py
```

Fix every `ERROR`. Read every `review` line and either change the code or explain in your summary why it's fine (for
example "touches a password field" from a selector that only skips such fields).

## 7. Propose it

Commit the kit folder, its new package in `packages/` and `index.json` together, on a branch, and open a pull request
(or tell the user it's ready for one). In the pull request or your summary, list:

- each command, what it returns, and the inputs you ran it with (not the results: they carry the user's data);
- what you couldn't test (consequential steps, pages you couldn't reach, the run in elfhub itself);
- the `review` lines and why each is fine.

Never copy what a page showed (names, messages, addresses) into the kit, its examples or the pull request.

## 8. Changing a kit later

Edit the files, raise `version` (patch for fixes, minor for new commands), run, build, propose. Keep a command's slug
unless it now does a different job: elfhub matches commands by slug across versions and keeps the user's own changes.
