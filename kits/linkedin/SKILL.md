---
name: linkedin
description: Reads LinkedIn for the signed-in user, starting with the connection invitations waiting for them. Use when the user asks who wants to connect with them on LinkedIn or wants a list of their pending invitations.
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

## About the site

- The invitation list loads as you scroll; the "Focused" tab label shows the total ("Focused 32"). Compare against it to
  tell whether the whole list loaded.
- LinkedIn's terms restrict automated access. Keep to reading what the user could read themselves, at a human pace.
