---
name: google-calendar
description: "Google Calendar (calendar.google.com): list events for a day or date range, search events, read one event with its guests and responses, find free time inside working hours, and list the calendars shown; draft an event without saving, then save it, respond to an invitation, or delete one event as separate, confirmed steps. Use when the user wants to check, plan around, answer or manage their Google Calendar."
license: MIT
compatibility: Commands need a Kit Spec host (such as elfhub); the instructions work in any agent that can use a browser.
metadata:
  kit-spec: "0.1"
---

# Google Calendar

Lets an agent work with the user's own Google Calendar on calendar.google.com: see what is on for a day or a range,
search past and future events, read one event's details and guest responses, find free slots inside working hours, and
see which calendars are shown. Reading commands come first; **nothing is saved except by `save-event`, nothing is sent
to an organizer except by `respond-to-invitation`, and nothing is deleted except by `delete-event` — hosts confirm
each of those with the user on every run**, and `save-event` and `delete-event` can also email guests. The kit never
signs in, never solves a human-verification challenge, never changes calendar settings or which calendars are shown,
and works one event at a time at a human pace.

## Commands

- `list-events` (read, navigate): events in Google Calendar for one day or an inclusive date range, in the calendar's
  timezone — title, start, end, all-day flag, calendar name, location when shown, event id and a link. With no dates it
  lists today and the next 7 days; with only `start-date` it lists that day; with only `end-date` it lists from today
  through `end-date`. Reads the Schedule (agenda) view, moving the mini calendar to the start date and moving on
  when the agenda shows only its next batch (about 40 events); `completeThrough` says the last date the list is
  complete through, and the note says if it stopped early. By hand: open Schedule in Google Calendar, go to the date,
  and read the list (moving forward until the range is covered).
- `search-events` (read, navigate): what Google Calendar's own search finds for a query, past and future — title, start, end, all-day flag, calendar
  and location. Calendar shows at most 200 results; the note says when there are more, so narrow the query. Search
  results don't carry an event id that opens in other views: run `list-events` for an event's date to get its
  `eventId`. By hand: type the query into Google Calendar's search box and read the results.
- `read-event` (read, navigate): opens one event by its `event-id` (from `list-events`) and returns title, start and end (or all-day
  dates), calendar, location, description (cut at 4,000 characters), guests with each guest's response, organizer,
  your own response, and any meeting link. By hand: open the event and read its details; guest responses are in the
  Guests panel.
- `find-free-time` (read, navigate): free slots of at least `min-minutes` between two dates (inclusive) inside working
  hours, worked out from the events shown in the calendar. Defaults: today and the next 7 days, 09:00–17:00, 30
  minutes, weekdays only. All-day events do not block time by default (their dates are returned in `allDayDates`; pass
  `all-day-is-busy=true` to block those days). Timed events that can't be read leave their day out of the slots and
  are listed in `uncertainDates` with a note. Today's slots start from the current time in the calendar's timezone
  when the page shows it (otherwise the note says so). Reads the agenda until the whole range is covered, and
  `completeThrough` says how far slots were checked. By hand: look at the day's events and find the gaps between them
  inside the working hours.
- `list-calendars` (read, navigate): the calendars in the left side list (My calendars and Other calendars) and
  whether each one is currently shown (its checkbox ticked). Waits for the list rows to appear and settle; throws a
  clear error if they never appear. By hand: open the side drawer and read the calendar list.
- `draft-event` (fill, navigate): opens the new-event editor with the title through its event template address,
  then fills date, end date, start and end time, location, description and guests (as chips) in the page, without
  saving. Times are committed through the editor's own time dropdown and checked against Calendar's real state by
  moving the start time, requiring the end to shift by the same length, then restoring it; location and description
  are checked through Calendar's own handlers (Maps preview for location, description validation state) and must
  survive the time check; fields are only reported in `filled` after those checks pass. An end at or before start
  (or a default hour past midnight) ends on the next day unless `end-date` says otherwise; `endDate` and `note`
  report it. The editor stays open for `save-event`; closing it discards the draft. Nothing is saved and no guest is
  emailed. By hand: click Create, fill the fields, and stop before Save.
- `save-event` (submit, message): clicks Save on the editor left open by `draft-event`. Saves the event on the
  calendar (submit); if the draft has guests, Google Calendar may email them an invitation or ask before sending
  (message). Returns the `title`, `start` and `end` shown in the editor so the caller can compare them. Refuses if no
  editor is open, Save is disabled, or the optional `title` input doesn't match the open draft's title. By hand:
  review the open editor and click Save.
- `respond-to-invitation` (submit, message): answers an invitation for one event (by its `event-id` from `list-events`) with `yes`, `no` or `maybe` by
  clicking the response button on the event's details dialog. Saves the response on the event (submit) and sends the
  reply to the organizer (message). For a recurring invitation it chooses "This event" if Google Calendar asks.
  Refuses if the event's dialog has no response buttons. It only acts on a new prompt that appears after the click
  and reports success only when the response is recorded and no prompt is left open. By hand: open the invitation and
  click Yes, No or Maybe.
- `delete-event` (delete, message): deletes one event by its `event-id` (from `list-events`) by clicking Delete on the event's details
  dialog. Removes the event (delete); if it has guests, Google Calendar may email them a cancellation (message).
  Refuses if the event's dialog has no Delete button (for example a holiday or a calendar the user can't change). For
  a recurring event it chooses "This event" if Google Calendar asks, and handles known follow-up prompts (This event,
  Send cancellation, Delete) only inside a new dialog; it reports success only when no prompt is left open, and
  returns `deleted: false` with a note for an unknown prompt. By hand: open the event and click Delete, then answer
  any prompt Google Calendar shows.

## About Google Calendar

- The commands work on `calendar.google.com` with the **first signed-in account** (`/u/0`). If several accounts are
  signed in and the wrong one is first, sign the others out of this window or move the account that matters to the
  top.
- The commands find controls by their **English** labels and Google Calendar's own element ids (`#xTiIn`, `#xSaveBu`,
  `#xRsvpYesBu`, `#xDetDlgDelBu`…), matching Google Calendar's interface language setting (English).
- Dates and times are in the calendar's own timezone (the timezone Google Calendar shows), not necessarily the
  computer's timezone. Dates in inputs and outputs are ISO (`YYYY-MM-DD`); timed starts and ends are local wall times
  (`YYYY-MM-DDTHH:mm`) without an offset. For all-day events `end` is exclusive (the day after a one-day event).
- `list-events`, `search-events` and `find-free-time` read the Schedule (agenda) view, which lists events from the
  start date onward; `list-events` and `find-free-time` filter to the requested range. Timed rows take their date
  and time from the row's own date and time gridcells (for example `10 – 11am`, `11:30am – 12:30pm`, `4 – 4:30pm`,
  `10pm – 1am`); the event label is used for the split-day marker and full multi-day range. A timed event that runs
  past midnight is shown by Google Calendar as separate `(Day n/m)` rows; the commands merge those rows into one
  event with the real title and its real start and end across days, including when the range includes only one of
  those days. A title that really contains `(Day 1/2)` is kept unless the label's own `(Day n of m)` split marker
  shows it was added by Calendar. Agenda rows and search results carry the event id, calendar, date/time and
  location; the event's own page (`read-event`) has guests, responses and the full description.
- `find-free-time` treats every timed event shown as busy; all-day events are returned in `allDayDates` and are
  busy only when `all-day-is-busy=true`. It does not read the "Show as" (busy/free) setting of individual events. It
  defaults to weekdays only; pass `weekdays-only=false` to include weekends. Event times come from the row's own time
  cell first and the label with the title removed; an event whose time can't be read makes its day uncertain and that
  day is left out of the slots.
- `draft-event` fills the editor with simulated typing so Google Calendar's own date and time widgets accept the
  values; it never clicks Save. `save-event` only works on the editor left open in the same browser session.
- Google Calendar's search shows at most 200 results per search. `list-events` and `find-free-time` read the agenda
  from the start date in batches of about 40 events, moving on with the mini calendar until the range is covered.
  They wait for the agenda heading's event count to agree with the drawn rows and for the page's own
  `fetcheventrange` requests to go quiet, and confirm short or empty pages with a second agreeing read; if a page
  never settles they fail with a clear error. If they have to stop early, `completeThrough` and the note say the
  last date that is complete. Ranges far in the past or future may need several mini-calendar clicks (up to 6 years).
- Google Calendar briefly returns an `Error 403 (Forbidden)` page after rapid repeated loads. That page has no retry
  control the commands can click, so they fail with a clear message asking you to wait a few seconds and run again.
- Attaching files, recurrence rules, reminders, colors, calendar selection and settings are not changed by these
  commands; leave them to the user in the editor.
- Google Calendar's terms: the kit reads and acts only on the user's own account, at a human pace, one event at a
  time; it never signs in for the user, never solves human-verification challenges, and must not be used for bulk
  invites or automated scheduling.

## What the user always does

- Signs in to Google Calendar; the kit never enters credentials or codes.
- Confirms every `save-event`, `respond-to-invitation` and `delete-event` run — hosts ask first, every time. The kit
  never saves, responds or deletes on its own, and never emails a guest without one of those confirmed commands.
- Checks the event before saving: `draft-event` leaves the editor open for the user to review, and `save-event` can
  take a `title` to refuse if the wrong draft is open.
- Decides the answer to an invitation; the agent should not choose Yes, No or Maybe without the user's instruction,
  and should say which event and organizer the response goes to.
- Checks before deleting: deletion can't be undone from this kit (Google Calendar may offer Undo briefly), and guests
  may receive a cancellation.
- Provides the words of anything that goes out: event descriptions and invitation responses carry only what the user
  gave or approved, and anything with legal, financial or personal significance is read back for the user's yes.
