---
name: job-applications
description: "Job boards on Greenhouse (boards.greenhouse.io, job-boards.greenhouse.io), Lever (jobs.lever.co) and Ashby (jobs.ashbyhq.com): list every open role on a company's board, read a posting and its application form, fill an application from the user's details without sending it, and submit it as a separate, confirmed step. Use when the user wants to find roles or apply on one of these boards; no sign-in is needed."
license: MIT
compatibility: Commands need a Kit Spec host (such as elfhub); the instructions work in any agent that can use a browser.
metadata:
  kit-spec: "0.1"
---

# Job applications

Lets an agent work with a company's public job board when it runs on Greenhouse, Lever or Ashby:
see every open role, read postings and application forms, prepare an application, and send it as
a separate step the user confirms. Reading commands come first; **nothing is ever sent except by
`submit-application`, which hosts confirm with the user on every run.** The kit never signs in
(boards are public), never solves a human-verification challenge, and never answers voluntary
self-identification or legal-declaration questions — those, and the résumé upload, always stay
with the user.

## Naming a board

A board is named by its **address**: `https://boards.greenhouse.io/<company>` or
`https://job-boards.greenhouse.io/<company>` (Greenhouse), `https://jobs.lever.co/<company>`
(Lever) and `https://jobs.ashbyhq.com/<company>` (Ashby). Open that address first; every command
runs on the page in front and tells the agent when the wrong page is there (passing the address
as the `board` or `job-link` input makes the command check it). Many companies point their board
address at their own careers site or redirect between the two Greenhouse hosts — if the board
doesn't look like one of these three systems, the kit says so rather than guessing.

## Commands

- `list-open-roles` (read, navigate): every role on the board in front — title, team, location
  and posting link, after loading the whole board (Greenhouse boards page 50 roles at a time;
  the command steps through every page; the count it read is compared with the count the board
  states). Optional `query` (title/team) and `location` (location/work type) filters, and `board`
  to check the right board is in front. By hand: open the board and read the list; the filters
  are the board's own search, narrowed by hand.
- `read-job-posting` (read, navigate): the posting in front — title, company, team, location,
  salary when the page shows it, the description (trimmed when long) and the `applyLink` where
  the application form lives. Open the posting first (its link comes from `list-open-roles`).
  By hand: open the posting and read it.
- `read-application-form` (read, navigate): the form in front — every question with its type,
  whether it's required, the choices it offers and what it's for (contact details, links, résumé
  upload, screening, voluntary self-identification, legal declaration). Runs on the page
  `read-job-posting` returned as `applyLink`: on Greenhouse that is the posting page itself (the
  form is on it), on Lever the posting's `/apply` page, on Ashby the posting's `/application`
  page. By hand: open the form and read the questions.
- `fill-application` (fill, navigate): fills the form in front from the inputs given and
  **stops before Submit** — `full-name`, `email`, `phone`, `links` (one per line, `Label: URL`),
  and `answers` (one per line, `Question: answer`). Returns `filled` — each choice filled as the
  question with the exact option chosen — and `leftForTheUser`. A choice answer must be the
  choice's own text: an exact match wins, and a partial match is used only when it sits on whole
  words and just one choice fits it; anything ambiguous or unmatched is left for the user with the
  fitting choices listed. A question label is matched the same way: exactly, or partially only
  when just one question on the form fits it. It never fills voluntary self-identification, legal
  declarations or consent questions, résumé or cover-letter uploads, or fields that load choices
  as you type (city and country lookups): they all appear in `leftForTheUser`, along with any
  question the inputs don't answer. By hand: open the form and type the answers in.
- `submit-application` (submit): presses the form's Submit button **once**, only on a form
  `fill-application` left open, and only when every required question is answered. Refuses —
  without pressing anything — when no form is open, when required questions are still empty
  (including a required résumé that hasn't been attached), or when the site is showing a CAPTCHA.
  Hosts confirm every run with the user. By hand: read the filled form over and click Submit.

## About these boards

- **Greenhouse**: the application form is embedded on the job posting page, so
  `read-application-form` and `fill-application` run there directly. Boards list 50 roles a
  page; `list-open-roles` presses the board's own next-page button until it stops. The form's
  dropdowns (Greenhouse uses type-ahead selects) are opened one at a time to read or pick a
  choice, and closed again. The phone field reformats the number as typed; the digits are
  checked, not the formatting.
- **Lever**: the application form is a separate page at the posting's address plus `/apply`.
  Boards hold the whole list on one page. Some companies replace the standard Lever board with
  their own design; if the kit doesn't recognize it, it says so instead of guessing.
- **Ashby**: the application form is the posting's Application page (its address plus
  `/application`). Boards draw themselves in the browser and state their count; the commands
  wait until the count they state has loaded and read the list twice before trusting it.
- **Voluntary self-identification** (gender, race, veteran status, disability and similar
  questions, on Greenhouse in the "Voluntary Self Identification" section) and **legal
  declarations or consent** (acknowledgements, privacy or data-processing consents, "double-check
  your information") are never filled, even when an answer is given for them. They are listed in
  `leftForTheUser` for the user.
- **Tick boxes on Greenhouse** and any kind of Ashby question the kit doesn't recognize are left for the
  user; `submit-application` refuses an Ashby form that has a question it can't check.
- **CAPTCHAs**: some boards show reCAPTCHA, Turnstile or hCaptcha challenges when an application
  is sent. The kit never touches one; `submit-application` refuses while a challenge is showing,
  and the user solves it themselves.
- **Company names** are read from the page's own title and headings, so they can be blank on
  heavily customized boards.
- These boards are public job listings. Reading them is what any visitor's browser does; the kit
  reads at a human pace, one board at a time, and only prepares applications to be sent with the
  user's confirmation.

## What the user always does

- Attaches the résumé (and cover letter) themselves: the kit never uploads files.
- Answers voluntary self-identification and legal-declaration questions themselves.
- Solves any CAPTCHA themselves.
- Confirms every `submit-application` run — hosts ask first, every time, and the agent should
  read back what was filled into the form (from `fill-application`'s result) before that yes.
