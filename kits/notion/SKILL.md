---
name: notion
description: "Notion (app.notion.com): search pages and databases, list the pages in the sidebar by section (Favorites, Teamspaces, Shared, Private), read a page's full content as Markdown, and read a database view's columns and rows. Use when the user wants to find, browse or read something in their Notion workspace. Read-only: it never edits, creates, comments on, shares or changes anything in Notion."
license: MIT
compatibility: Commands need a Kit Spec host (such as elfhub); the instructions work in any agent that can use a browser.
metadata:
  kit-spec: "0.1"
---

# Notion

Lets an agent read the user's own Notion workspace on **app.notion.com**: search with Notion's own search, list the pages in the
sidebar by section, read a page's content (headings, lists, to-dos, toggles, tables, code, callouts, quotes, and links to
subpages and databases), and read the visible view of a database. This kit is **read-only**: it changes nothing in Notion.

## Commands

- `search-pages` (read, navigate): searches the workspace with Notion's own search (`query`, optional `limit`, default 50)
  and returns each result's title, where it lives (`location`), type (`page` or `database`), last edited date when shown
  (`lastEdited`), and link, plus the total Notion reports (`pageTotal`) and a `note` when the results are cut or empty.
  By hand: open Notion, click **Search or ask** in the left sidebar, type the query, and read the results.
- `list-my-pages` (read, navigate): lists the pages and databases shown in the left sidebar, grouped into sections
  (Favorites, Teamspaces, Shared, Private), with title, type (`page` or `database`) and link. Optional `limit` (default
  200). The `note` says when a section is collapsed or missing and when nested pages are not expanded. By hand: open
  Notion and read the left sidebar; click the arrow beside a page to see nested pages.
- `read-page` (read, navigate): reads one page by `page` (a Notion link or 32-character id) and returns its title,
  `lastEdited` when Notion shows it, and its content as simple Markdown: headings, bulleted/numbered lists, to-dos with
  `[x]`/`[ ]`, toggles (with their content), simple tables, code blocks, callouts, quotes, dividers, and links to subpages
  and databases. Long pages are read block by block while scrolling. Content over the result limit is cut with
  `contentLength`, `truncated` and `nextStart`; pass `start` to read on. By hand: open the page and read it; click a
  closed toggle's arrow to see what is inside.
  A database entry's `properties` and the `comments` at the top of a page come in their own fields, on the first part only;
  comments inside the text aren't included.
- `read-database` (read, navigate): reads the **visible** view of a database by `page` (a link or 32-character id) and
  optional `limit` (default 100): the view's name, its columns and every row with its values and link. Table views give
  property columns and row values; board views give the board's group columns and card rows (the note explains what the
  view shows). It never switches views or changes filters or sorts. By hand: open the database and read the visible view.

## About Notion

- Pages open at **app.notion.com** (old `www.notion.so` and `www.notion.com` page links redirect there; the commands
  accept either a full page link or the page's 32-character id). The commands need the user to be signed in in the
  browser window, and the left sidebar must be open for `search-pages` and `list-my-pages`.
- The commands find Notion's controls by their **English** labels (**Search or ask**, **Open**/**Close**, the sidebar
  sections) and by Notion's stable `notion-*` block and collection classes, matching Notion's interface language setting.
- Notion draws long pages and database views virtually: blocks and rows near the screen exist in the page and far ones
  are dropped. The commands collect by block or row id while scrolling to the real end, and the `note` says when they
  stopped before the end; a partial result is never presented as complete.
- Closed toggles hide their content. Opening a toggle is local to the browser (it sends no save to Notion and does not
  change the page for other people), so `read-page` opens closed toggles while reading and includes their content. If a
  toggle cannot be opened, its content is left out and the `note` says so.
- Sidebar sections are not expanded by `list-my-pages`: nested pages stay collapsed unless they are already expanded in
  Notion, and the `note` says when collapsed pages were left out.
- `read-database` reads only the visible view. Board views are tested; table views have not been run on a live
  workspace table yet, so compare the first result with the page. A table view shows property columns and values; a board view shows its
  group columns and card titles (other properties are not on screen in that view); other view types return the visible
  item titles and links with a note. An empty view is reported only when the view itself shows its empty message.
- Results are limited to 64,000 characters of JSON. `read-page` cuts long content with `nextStart` and takes `start` to
  read on; the list commands take `limit` and say in `note` what was left out.

## What the user always does

- Signs in to Notion; the kit never enters credentials or codes and never solves a CAPTCHA or unusual-traffic page.
- Makes any change in Notion (editing, creating, ticking to-dos, comments, favorites, sharing, deleting, views, filters,
  sorts): this kit only reads. It never types into a page (the only typing it does is into Notion's search box), never
  clicks inside page text, and never opens settings, members or billing.
