---
name: github
description: "GitHub (github.com): read your repositories, a repository's README and facts, issues, pull requests, your assigned/created/review-requested work and unread notifications; draft a new issue, create it as a separate confirmed step, and post one comment on an issue or pull request. Use when the user wants to check or act on GitHub issues, pull requests, repositories or notifications."
license: MIT
compatibility: Commands need a Kit Spec host (such as elfhub); the instructions work in any agent that can use a browser.
metadata:
  kit-spec: "0.1"
---

# GitHub

Lets an agent read and act on GitHub as the signed-in user on github.com, using the page like a person would (never
api.github.com). Reading commands come first; **nothing is created or posted except by `submit-issue` and
`comment-on-issue`, which hosts confirm with the user on every run**. The kit never signs in, never solves a
human-verification challenge, never opens a notification (opening one marks it as read), and changes no stars,
forks, follows, settings or read state.

## Commands

- `list-my-repos` (read, navigate): your own repositories (`owner:@me`), with `query` to filter: name, visibility,
  description, language, updated and link. Reads up to 5 pages of 30 and reports the page's own total, with a note
  when more were left out. By hand: open github.com/repos and look under "My repositories".
- `read-repo` (read, navigate): a repository's home page — description, stars, forks, default branch, license, latest
  release and README text. By hand: open `github.com/<owner>/<repo>` and read the About box and README.
- `list-issues` (read, navigate): a repository's issues, filtered by `state` (open/closed/all) and optional `query`:
  number, title, state, author, labels, comment count and link. Reads up to 5 pages of 25 and reports the page's own
  total, with a note when more were left out. By hand: open the repository's Issues tab and filter.
- `read-issue` (read, navigate): one issue — title, state, author, body, labels, assignees and every comment (author,
  date, body). Presses the timeline's Load more control to expand collapsed comments; `note` says so if comments
  still couldn't be loaded or text was cut short. By hand: open `github.com/<owner>/<repo>/issues/<number>` and click
  Load more until every comment shows.
- `list-pull-requests` (read, navigate): a repository's pull requests, filtered by `state` (open/closed/all) and
  optional `query`: number, title, state (open/closed/merged), draft flag, author, labels, comment count, review state
  and link. Reads up to 5 pages of 25 with `pageTotal` and a `note` when more exist. By hand: open the Pull requests
  tab and filter.
- `read-pull-request` (read, navigate): one pull request — title, state, author, base and head branches, description,
  checks summary, review state and changed-file count. By hand: open
  `github.com/<owner>/<repo>/pull/<number>` and read the Overview.
- `list-my-work` (read, navigate): open issues and pull requests chosen by `role`: `assigned` (assigned to you),
  `created` (opened by you) or `review-requested` (waiting for your review). Returns type, repository, number, title,
  state, draft/review state for pull requests, author, labels, comment count and link. Reads up to 5 pages with the
  page's total and a `note` when more exist. By hand: use GitHub's Issues search with `assignee:@me`,
  `author:@me` or `review-requested:@me`.
- `list-notifications` (read, navigate): notifications from the notifications list page, unread by default
  (`query` defaults to `is:unread`; pass an empty string for all): title, repository, type, unread, updated and link.
  Never opens a notification or marks anything as read. `nextCursor` and `note` say when another page exists; pass it
  as `after`. By hand: open github.com/notifications and read the list; don't click a notification you want to keep
  unread.
- `draft-issue` (fill, navigate): opens a repository's new issue form and fills `title` and optional `body`, stopping
  before Create. If the repository shows a template chooser it opens a blank issue when offered, otherwise the first
  template, which `template` and `note` name so the user can check it. Returns `filled` and `leftForTheUser`; the draft stays open for `submit-issue`. By hand: open
  `github.com/<owner>/<repo>/issues/new`, choose a template if asked, and type the title and body.
- `submit-issue` (submit, publish): creates the issue draft that `draft-issue` left open. Refuses when no new issue
  form is open or when the title is empty, and clicks Create only once. By hand: review the open draft and click
  Create.
- `comment-on-issue` (submit, publish): posts one comment with `body` on an issue or pull request (number in
  `owner`/`repo`). Fills the comment box, verifies the text, clicks Comment once and checks the new comment appeared.
  Refuses if the box already holds an unsent draft, so the user's own unfinished comment is never overwritten.
  By hand: open the issue or pull request, type the comment at the bottom and click Comment.

## About GitHub

- The commands read GitHub's rendered pages in the signed-in session. GitHub lists are paginated and some filters and
  pagination change the page without a full reload; the list commands apply GitHub's own filter and pagination and
  wait for the requested page before reading it.
- GitHub shows 25 issues or pull requests per page and 30 repositories per page. List commands read up to the first 5
  pages, return the page's own total in `pageTotal`, and put what was left out in `note`. Narrow `query` to see more.
- An empty list is only returned when GitHub's own empty-results or empty-state message is present; otherwise the
  command fails with a clear error instead of pretending the list is empty.
- Issues and pull requests use GitHub's newer React page layout. `read-issue` and `read-pull-request` read the fields
  GitHub shows there; if GitHub changes the layout the command fails with a message rather than returning empty data.
- `list-notifications` only opens the notifications list page. It never clicks a notification link, so nothing is
  marked read. Opening a notification by hand in the same session will mark it read.
- GitHub issue templates: repositories with a template chooser show `/issues/new/choose`; `draft-issue` clicks a
  template link (preferring a blank issue) inside that page, which GitHub opens without leaving the page.
- GitHub's terms: use the kit only on the user's own account, at a human pace, one action at a time; don't use it for
  bulk comments, mass filing or engagement automation, and never solve CAPTCHAs or sign in for the user.

## What the user always does

- Signs in to GitHub in the browser; the kit never enters credentials, one-time codes or tokens, and never uses the
  GitHub API or `gh`.
- Confirms every `submit-issue` and `comment-on-issue` run — hosts ask first, every time. The agent should read back
  the title and body of an issue or the text of a comment before submitting.
- Provides the words of anything that goes out: issue titles/bodies and comments contain only text the user gave or
  approved for that issue or comment.
- Reviews anything with legal, financial, security or personal significance before it is posted, and handles private
  repository access, notifications they want to keep unread, and any follow-up prompts themselves.
