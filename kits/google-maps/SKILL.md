---
name: google-maps
description: "Google Maps (www.google.com/maps): search for places such as coffee shops or businesses, read one place's address, phone, website, rating, category and opening hours, and get directions with routes and steps for driving, transit, walking or cycling. Use when the user wants to find places, look up a place's details, or plan how to get from one place to another on Google Maps. Read-only and needs no sign-in."
license: MIT
compatibility: Commands need a Kit Spec host (such as elfhub); the instructions work in any agent that can use a browser.
metadata:
  kit-spec: "0.1"
---

# Google Maps

Lets an agent read Google Maps on `www.google.com/maps`: search for places, read a place's contact details and
opening hours, and get routes and directions between two places. Every command is read-only (`read`, `navigate`):
nothing is saved, reviewed, shared, sent, booked or changed, and the kit never signs in, never requests location
access and never solves a CAPTCHA or unusual-traffic page.

## Commands

- `search-places` (read, navigate): searches Google Maps for `query` (for example "coffee near Union Square San
  Francisco") and returns up to `limit` (default 20) places: name, rating, review count, category, address, open state
  and Google Maps link. Sponsored results are left out and counted in `note`. Handles a query that opens one place
  directly (returns that one place). Uses the page's own "You've reached the end of the list." marker to prove the list
  is complete; `pageTotal` is returned when the marker was reached, and `note` says when results were limited, left
  out, or fields weren't shown. By hand: search on Google Maps and read the results list on the left, skipping cards
  marked Sponsored.
- `read-place` (read, navigate): opens one place by `place` (name and address, or enough detail to open just that
  place) and returns name, category, rating, review count, price level, address, phone, website, plus code, every
  day's opening hours the page shows, current open state and link. The opening-hours dropdown is expanded first.
  Fields the page doesn't show are `null` and listed in `note`. By hand: search the place, open its result, expand the
  hours dropdown and read the Overview/About panel.
- `get-directions` (read, navigate): gets directions from `from` to `to` in `mode` (`driving` default, `transit`,
  `walking` or `cycling`). Returns the mode actually selected, the starting-point and destination names Google Maps
  settled on (`from`, `to`), every route offered with duration, distance, summary and any extra note, and the steps of
  the first route from its Details view. Check the returned `from` and `to` names to catch a wrong place guess. By
  hand: open Google Maps directions, enter both places, choose the travel mode, read the route list and click Details
  on the first route.

Not included: reading or sorting reviews. As of late September 2026 Google Maps requires a Google sign-in to sort
reviews or load more than the few preview reviews, and the headless limited view shows no reviews at all. The kit never
signs in, so a reliable `read-reviews` command can't be built without an account; it was left out rather than returned
partially or unreliably.

## About Google Maps

- **Language and region.** Command addresses add `hl=en`, so the interface is English. Some parsing still uses English
  labels or text: rating/review aria-labels ("4.7 stars 995 Reviews"), field aria-label prefixes ("Address:", "Phone:",
  "Website:", "Plus code:"), open-state lines ("Open", "Closed", "Closes soon", "Opens"), the hours control ("Hours"),
  the end-of-list marker ("You've reached the end of the list."), the "Sponsored" badge, travel-mode labels
  ("Driving", "Transit", "Walking", "Cycling"), the "Details" button, and transit-leg words ("Walk", "About", "(N
  stops)", "Stop ID"). Everything else uses structure or attributes: `[role="article"]`, `[data-trip-index]`,
  `[data-stepindex]`, `data-group-id`, `aria-checked`, `aria-label` values and links. Place names, addresses,
  durations and distances are returned as the page shows them and depend on the place's region and Google's language
  (for example miles vs kilometres, 12-hour times); they are not normalised.
- **Headless limited view.** Google Maps shows a lighter "limited view" in headless Chrome (and some signed-out
  automation). In it, search result cards often omit review counts, and a place page omits review counts, the Reviews
  tab, price level and all but today's opening hours. The commands still work there: missing fields are `null` and
  `note` says what wasn't shown (and when the limited view is why). In a normal browser view the same commands return
  review counts and all seven days of hours. Price level is often not shown on current place pages at all, so it is
  `null` with a note when absent.
- **Search results.** Results load in batches as the feed (`[role="feed"]`) is scrolled; cards are
  `[role="article"]`. Some cards repeat while loading, so places are de-duplicated by place-link path. Sponsored cards
  are excluded and counted in `note`. The list ends with the page's own "You've reached the end of the list." marker;
  if that marker isn't reached, the result says the list may be incomplete instead of claiming it is whole.
- **Directions.** The travel mode is selected by clicking the page's mode radio and verified by its `aria-checked`
  state and the first route's mode icon before routes are read. Google Maps may settle on a different place name than
  the input guessed; `from` and `to` are the names shown in the page's origin and destination fields. Live traffic and
  departure time affect durations, summaries and even how many driving routes are offered. In transit mode Google Maps
  can also offer a walking route at the bottom of the list; it is included with `kind: "Walking"`. Transit route cards
  don't show a distance, so `distance` is `null` for them. Steps come from the first route's Details view: turn-by-turn
  steps for driving, walking and cycling, and the walking/transit legs for transit.

## What the user always does

- Nothing here changes anything on Google Maps; no sign-in is needed and the kit never signs in.
- The user decides what to do with the places and routes; the agent should show the returned place names and routes,
  including the settled `from` and `to` names and any `note` about missing fields or a limited view.
