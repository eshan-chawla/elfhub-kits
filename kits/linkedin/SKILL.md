---
name: linkedin
description: "Reads LinkedIn for the signed-in user: search jobs, read a job post in full, list their latest notifications, and list the connection invitations waiting for them. Read-only. Use when the user wants to find or read jobs on LinkedIn, asks what is new there, or asks who wants to connect with them."
license: MIT
compatibility: Commands need a Kit Spec host (such as elfhub); the instructions work in any agent that can use a browser signed in to LinkedIn.
metadata:
  kit-spec: "0.1"
---

# LinkedIn

Its commands only read LinkedIn's pages: none of them sends, accepts or changes anything there. Accepting, ignoring or
sending invitations and messages is always the user's own step.

## Commands

- `list-pending-invitations` (read): lists the pending connection invitations the user received, with each person's
  name, headline, mutual connections and profile link. By hand: open
  https://www.linkedin.com/mynetwork/invitation-manager/ , scroll the "Received" list until no more load (LinkedIn loads
  it as you scroll), and read each entry's name, headline and mutual-connections line.

- `search-jobs` (read, navigate): one page (about 25) of LinkedIn's job search for `query`: title, company, place, pay when
  shown, age, id and link. Put the place in the query ("data analyst in Austin, Texas"); `place` in the result says what
  LinkedIn understood. Pass `nextStart` as `start` for the next page. By hand: search on https://www.linkedin.com/jobs/ .
- `read-job` (read, navigate): one job post by `job-id`: title, company, the facts under the title, the full description,
  and whether it takes Easy Apply. LinkedIn marks the job as viewed. By hand: open the job's link.
- `list-notifications` (read, navigate): the latest notifications (20 unless `limit` says otherwise), with their age and
  link. **Opening that page clears the unread count on LinkedIn's bell**, so say so before running it. By hand: click the bell.

## About the site

- Job search is LinkedIn's newer one, which reads the query as plain words and ignores a separate place in the address. It
  shows no exact total ("99+ results"), and its results can drift from the query on later pages.

- The invitation list loads as you scroll; the "Focused" tab label shows the total ("Focused 32"). Compare against it to
  tell whether the whole list loaded.
- **LinkedIn's terms restrict automated access, and it can limit or close accounts for it.** Keep to what the user could
  read themselves, at a human pace: a page or two of results and the few jobs that matter, never whole result lists, and
  no collecting of people's profiles. Don't schedule these commands to repeat often.
- If LinkedIn shows a sign-in page, a security check or a CAPTCHA, stop and leave it to the user.
- Messages have no command: opening LinkedIn's inbox opens a conversation, which marks it as read.
- Applying, saving jobs, connecting and messaging are always the user's own step.
