---
name: slack
description: "Slack's web app (app.slack.com), signed in: list the channels and direct messages in the sidebar and what's unread without opening it, read a channel's latest messages or a thread, and search the workspace with Slack's own search. Read-only. Use when the user wants to see what's happening in Slack, catch up on a channel or thread, or find messages — not for sending anything."
license: MIT
compatibility: Commands need a Kit Spec host (such as elfhub); the instructions work in any agent that can use a browser.
metadata:
  kit-spec: "0.1"
---

# Slack

Lets an agent read the user's own Slack workspace in the web app (app.slack.com): the sidebar's
channels and direct messages, what's unread (without opening it, so nothing gets marked as
read), the latest messages of a channel, a thread, and Slack's own search. **The kit is
read-only**: it never sends, drafts, reacts, edits, deletes, joins, leaves, mutes or opens a
profile, huddle or settings page. The only place it ever types is Slack's search box, and it
checks the box is focused before pressing a single key.

## Commands

- `list-channels` (read, navigate): the channels and direct messages in the sidebar, by section
  (Channels, Direct messages, Apps, Starred…): name, kind (channel, private channel, direct
  message, group, app), whether it shows unread activity, its mention count, its id and a link.
  Only scrolls the sidebar, so nothing is opened or marked as read; collapsed sections are
  reported, not opened. By hand: read the left sidebar; bold names are unread.
- `list-unread` (read, navigate): only the sidebar conversations showing unread messages or a
  mention count, with the same fields — WITHOUT opening any of them, so nothing is marked as
  read. The note says the whole sidebar was read, which is what makes "nothing unread" a real
  answer. By hand: skim the sidebar for bold names and mention badges; don't click anything.
- `read-channel` (read, navigate): one channel or direct message's latest messages, oldest
  first: author, full time, text, reactions, reply count, file names, each message's permalink,
  and the conversation's id. **Opening a channel in Slack marks it as read — this command does
  exactly that, by design.** When Slack hides the author of a later message by the same person,
  the author is carried over from the message above and flagged `authorCarried`; long messages
  are expanded, or flagged `textCut`. By hand: open the channel and read it.
- `read-thread` (read, navigate): one thread, from a message's link (read-channel returns one
  per message): the first message and every reply in time order, with the thread panel's own
  reply count. **Opening the channel and the thread marks them as read — this command does
  exactly that, by design.** It opens the thread with Slack's own "Reply in thread" action but
  never types in the reply box. By hand: open the message's thread panel and read it.
- `search-messages` (read, navigate, fill): what Slack's own search finds for a query, in Slack's
  order: author, channel, time, text, a link, and Slack's own total. It types the query into
  Slack's search box — the only field this kit ever types in — checks it's focused first, and
  presses Enter; it never opens a result, so nothing is marked as read. Slack's operators work
  (`from:`, `in:`, `before:`, `after:`, `has:link`…). By hand: click Search in the top bar, type
  the query, press Enter, and read the results.

## About Slack's web app

- The commands work on `app.slack.com`, in the workspace the browser is signed in to. If
  several workspaces are signed in, the one the app opens is the one they read.
- The sidebar, the message list and search results are **virtual lists**: Slack keeps only the
  rows near the screen and drops them again as you scroll. The commands collect row by row, by
  each row's own key, while scrolling to the real end of the list, so nothing is missed,
  repeated or reordered; the notes say when a list may still be incomplete (collapsed sections,
  a limit, or the end not reached). `list-channels` and `list-unread` list only conversations:
  Slack's own utility rows in the sidebar (Threads, Huddles, "Add channels", section banners)
  are left out, and collapsed sections are reported rather than opened.
- In a channel, **later messages by the same person hide the author**; `read-channel` carries
  the author over from the message above and marks it with `authorCarried: true`, so a reader
  can tell carried authors from shown ones.
- Long messages are shortened behind a **"See more"** button; the commands expand it, and when
  it won't expand they say so with `textCut` and a note.
- Opening a channel or a thread **marks it as read** in Slack. `list-channels` and
  `list-unread` open nothing; `read-channel` and `read-thread` open exactly what they were
  asked to read, and say so in their descriptions here and in their `command.json`.
- A host refuses results over 64,000 characters of JSON; the reading commands cut what they
  return to fit and say so in a note.
- Tested live only on a very small workspace (one channel, one message, no search matches). Busy channels, threads with
  replies, unread badges, direct messages, reactions, files and search results were tested on a simulated page, so
  compare the first real results with what Slack shows.
- Search only finds what Slack's index holds; very new messages can lag behind it, and the
  search covers what the signed-in member can see.

## What the user always does

- Signs in to Slack; the kit never enters credentials or codes.
- Sends anything at all: messages, replies, reactions, threads, invitations, drafts. The kit
  has no command for any of it, and never types in a message or reply box.
- Decides what to open: `read-channel` and `read-thread` mark things as read, so the agent
  should say what it is about to open and use `list-unread` when the user only wants to know
  what's waiting.
- Slack's terms: the kit reads the user's own workspace, at a human pace, one conversation at a
  time; it must not be used for bulk scraping or engagement automation.
