---
name: gmail
description: "Gmail (mail.google.com): see the inbox, starred mail and what's unread, search all mail, read a conversation, list labels and drafts, draft new messages, replies and forwards, send them or a saved draft as a separate confirmed step, and organize the inbox by archiving, reporting spam, trashing, starring or unstarring, marking read or unread. Use when the user wants to check, work through, answer or tidy their Gmail."
license: MIT
compatibility: Commands need a Kit Spec host (such as elfhub); the instructions work in any agent that can use a browser.
metadata:
  kit-spec: "0.1"
---

# Gmail

Lets an agent work with the user's own Gmail on mail.google.com: see what's in the inbox, find and read conversations,
prepare replies, forwards and new messages, and tidy the inbox. Reading commands come first; **nothing is ever sent
except by `send-new-message` and `send-reply`, which hosts confirm with the user on every run**, and nothing is deleted
except by `trash-threads`, also confirmed every run. The kit never signs in, never solves a human-verification
challenge, and never sends bulk or automated-sequence mail: one conversation at a time, at a human pace, on the user's
own account.

## Commands

- `list-inbox` (read, navigate): the inbox's newest conversations — sender(s), subject, snippet, date, unread
  flag, paper-clip flag, and the `threadId` the other commands take. `unread-only` keeps just the unread ones. Gmail
  shows 50 at a time; `pageTotal` and a `note` say when older mail exists. By hand: open Gmail and skim the list;
  unread conversations are bold.
- `list-starred` (read, navigate): the starred conversations, newest first, with the same fields as `list-inbox`. By
  hand: open Starred in the left menu.
- `search-messages` (read, navigate): what Gmail's search finds for a query, newest first, with the same fields as
  `list-inbox`. Gmail's operators work (`from:someone`, `is:unread`, `has:attachment`, `larger:10MB`, `label:name`…).
  By hand: type the query into Gmail's search box.
- `read-thread` (read, navigate): one conversation, opened from its `threadId` — subject and every message's sender,
  email, date, body text (long messages cut at 4,000 characters) and attachment names. Collapsed messages are expanded
  first. By hand: open the conversation and read it; older messages may be collapsed — click one to expand it.
- `list-labels` (read, navigate): the views (Inbox, Starred, Sent…) and labels in the left menu, with unread counts
  where Gmail shows them. By hand: read the left menu.
- `list-drafts` (read, navigate): saved drafts, newest first — recipients, subject, snippet, date. By hand: open
  Drafts in the left menu.
- `draft-new-message` (fill, navigate): opens a compose window and fills To (each address becomes a recipient chip,
  as when typed), Cc, Subject and the body from what's given, without sending. Returns `filled` and `leftForTheUser`.
  The draft saves itself and stays open for `send-new-message`. By hand: click Compose and fill the fields.
- `draft-reply` (fill, navigate): opens a conversation, clicks Reply and types the reply text, without sending. The
  draft stays open in the conversation for `send-reply`. By hand: open the conversation, click Reply, type the reply.
- `draft-forward` (fill, navigate): opens a conversation, clicks Forward in the message menu (⋯) and fills the
  recipient and a note above the quoted message, without sending. The forward stays open in the conversation for
  `send-reply`. By hand: open the conversation, open the message's ⋯ menu, click Forward, fill To and a note.
- `send-new-message` (message): sends the draft open in the compose window (from `draft-new-message`). If input `to`
  is given, it refuses to send unless the draft is addressed to that address. By hand: click Send.
- `send-reply` (message): sends the reply or forward drafted in the open conversation (from `draft-reply` or
  `draft-forward`). If input `thread-id` is given, it refuses to send unless that conversation is the one open. By
  hand: click Send under the drafted message.
- `send-draft` (message): opens one saved draft from Drafts (by its thread id from `list-drafts`) and sends it. Refuses
  if the draft has no recipient, and if input `to` is given, refuses unless the draft is addressed to that address. By
  hand: open Drafts, open the draft, read it over, click Send.
- `archive-threads` (submit): archives the given conversations out of the inbox; they stay in All Mail and search.
  By hand: tick the conversations' checkboxes and click the Archive button.
- `report-spam` (submit): reports the given conversations as spam and moves them out of the inbox into Spam. By hand:
  tick the checkboxes and click Report spam.
- `trash-threads` (delete): moves the given conversations to Trash, where Gmail deletes them after 30 days. By hand:
  tick the checkboxes and click Move to trash.
- `mark-threads-read` (submit): marks the given conversations as read. By hand: tick the checkboxes and click Mark as
  read.
- `mark-threads-unread` (submit): marks the given conversations as unread, bold in the inbox again. By hand: tick the
  checkboxes and click Mark as unread.
- `star-threads` (submit): stars the given conversations to flag them for later; ones already starred are left alone
  and reported. By hand: click the star beside each conversation.
- `unstar-threads` (submit): removes the star from the given conversations; ones not starred are left alone and
  reported. By hand: click the filled star beside each conversation.

`archive-threads`, `report-spam`, `trash-threads`, `mark-threads-*`, `star-threads` and `unstar-threads` act on the
**inbox list**, so their thread ids come from `list-inbox` (run it again first if the inbox has moved on). To organize
mail found by search, search first, then archive from a fresh `list-inbox`.

## About Gmail

- The commands work on `mail.google.com` with the **first signed-in account** (`/u/0`). If several accounts are signed
  in and the wrong one is first, sign the others out of this window or move the account that matters to the top.
- The commands find buttons and fields by their **English** labels (Archive, Mark as read, Reply…), matching Gmail's
  interface language setting.
- Gmail shows the inbox and search results 50 conversations at a time. `list-inbox` returns that newest page and says
  in `pageTotal` and a `note` when there is older mail; reach older conversations with `search-messages` (`from:`,
  `after:`, `before:`, `label:`, `subject:`).
- `read-thread` opens conversations from All Mail, so it reaches inbox, archived and sent mail; conversations in Spam
  or Trash may not open — find them with `search-messages` and read them by hand.
- Attaching files to a message isn't supported by these commands; if the user wants an attachment, the draft is left
  open and the user attaches the file themselves before sending. Labels can be listed and searched (`label:name`) but
  not applied yet; moving a conversation to a label is done by hand.
- Gmail's terms: the kit reads and acts only on the user's own account, at a human pace, one conversation at a time;
  it never signs in for the user, never solves human-verification challenges, and must not be used for bulk mail or
  engagement automation.

## What the user always does

- Signs in to Gmail; the kit never enters credentials or codes.
- Confirms every send (`send-new-message`, `send-reply`) and every `trash-threads` run — hosts ask first, every time.
- Checks the recipient before a send: the agent should say who the draft is addressed to.
- Provides the words of anything that goes out: replies, forwards and new messages carry only text the user gave or
  approved for that message, and anything with legal, financial or personal significance is read back for the user's
  yes.
