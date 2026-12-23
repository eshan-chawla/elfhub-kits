---
name: youtube
description: "YouTube (www.youtube.com): search videos, read one video's details and transcript, list its top comments, list a channel's latest videos by @handle, read a public playlist in order, and list the signed-in user's subscriptions and playlists. Read-only: never likes, subscribes, comments, saves or changes anything. Use when the user wants to find, read, summarize or inspect YouTube videos, channels, playlists or subscriptions."
license: MIT
compatibility: Commands need a Kit Spec host (such as elfhub); the instructions work in any agent that can use a browser.
metadata:
  kit-spec: "0.1"
---

# YouTube

Reads YouTube on `www.youtube.com` without changing anything on the account: search results, one video's details and
transcript, top comments, a channel's latest videos, a public playlist, and the signed-in user's own subscriptions and
playlists. Every command only reads and navigates; none likes, subscribes, comments, saves, posts, buys or changes
settings. The kit never signs in, never solves a human-verification or "unusual traffic" page, and never reads cookies
or tokens.

**Watch history:** `read-video`, `read-transcript` and `list-comments` open the video in the signed-in browser, which
can add that video to the signed-in user's watch history. Say so when that matters to the user.

## Commands

- `search-videos` (read, navigate): searches YouTube for a `query` and returns up to `limit` regular video results
  (default 20): `title`, `channel`, `views`, `published`, `length`, `videoId` and `link`. Ads and Shorts are left out,
  and `note` says so. YouTube's search shows no total; `note` says whether the run stopped at `limit` or may be
  incomplete. By hand: type the query into YouTube's search box and read the regular video results, skipping promoted
  cards and the Shorts shelves.
- `read-video` (read, navigate): opens one video by `video-id`, pauses it, and returns `title`, `channel`,
  `subscribers`, `views`, `published` date, `likes`, the full expanded `description` and `link`. Opens the video (watch
  history). By hand: open the video, pause it, click "...more" under the description to read all of it, and read the
  title, channel, subscriber count, views, date and like count.
- `read-transcript` (read, navigate): opens one video by `video-id`, expands the description, clicks YouTube's own
  "Show transcript", and returns every transcript segment with its `timestamp` and `text`. A long transcript comes in parts:
  pass `nextSegment` back as `from-segment` to read on. Returns `hasTranscript:
  false` with a clear note when YouTube offers no transcript. Opens the video (watch history). By hand: open the video,
  click "...more" in the description, click "Show transcript", and read the timestamps and lines.
- `list-comments` (read, navigate): opens one video by `video-id` and returns up to `limit` top comments (default 20)
  in YouTube's default Top comments order: `author`, `text`, `likes`, `date` and `replyCount`, plus `pageTotal` when
  YouTube shows a comment total. Says clearly when comments are turned off (`commentsTurnedOff: true`) or the video
  has none. Opens the video (watch history). By hand: open the video, scroll to Comments, keep the default Top comments
  sort, and read the comments and the header count.
- `list-channel-videos` (read, navigate): opens a channel's Videos tab by `handle` (starting with `@`, e.g. `@YouTube`)
  and returns up to `limit` of its latest videos (default 20, Latest order): `title`, `channel`, `views`, `published`,
  `length`, `videoId` and `link`. YouTube shows no total for a channel's videos; `note` says whether it stopped at
  `limit` or may be incomplete. By hand: open `youtube.com/@handle/videos`, keep Latest selected, and read the video
  cards from the top.
- `read-playlist` (read, navigate): opens a public playlist by `playlist-id` (the `list=` part of its link) and returns
  up to `limit` videos (default 50) in playlist order with `position`, `videoId`, `type` (`video` or `short`), `title`,
  `channel`, `views`, `published`, `length` and `link`, plus the playlist's own `pageTotal`. Shorts are labeled and
  noted; `note` says when the playlist has more than `limit`. By hand: open the playlist URL and read the videos in
  order from the top, noting the "N videos" total in the header.
- `list-my-subscriptions` (read, navigate): lists the channels the signed-in user is subscribed to, up to `limit`
  (default 100): `name`, `handle`, `subscribers` and `link`. Requires being signed in; reads only the subscriptions
  list page. YouTube shows no total; `note` says whether it stopped at `limit` or may be incomplete. By hand: open
  YouTube's Subscriptions/Channels list page and read the channel cards.
- `list-my-playlists` (read, navigate): lists the signed-in user's playlists, up to `limit` (default 100): `title`,
  `playlistId`, `link`, `visibility`, and the count the page shows (`videoCount` for "N videos", `lessonCount` for
  "N lessons"; a Mix may show no count) with `countLabel`. Requires being signed in; reads only the playlists list
  page. YouTube shows no total; `note` says whether it stopped at `limit`, may be incomplete, or has lesson/Mix counts.
  By hand: open YouTube's Playlists page and read the playlist cards and their counts.

## About YouTube

- **Signed in vs signed out:** `list-my-subscriptions` and `list-my-playlists` need the user's signed-in YouTube
  session. The other commands work signed out; on a signed-out browser the `list-my-*` commands fail with a clear
  sign-in message rather than returning an empty list.
- **Search results:** YouTube's search page mixes regular videos with promoted/ad cards, Shorts shelves and other
  cards. `search-videos` returns only regular video results (`ytd-video-renderer`) and leaves out ads and Shorts; the
  `note` says so. Search has no total count, and YouTube often returns fuzzy matches even for odd queries, so a truly
  empty search is rare; when the page shows its own no-results message the command returns an empty list with a note.
- **Comments:** YouTube loads comments only after you scroll to the Comments section. `list-comments` scrolls there
  and waits for the page's own "Comments are turned off" message, its comment total, or comment threads. Top-level
  comments load in batches; when `limit` is larger than the first batch it scrolls for more. Comments are in YouTube's
  default order (Top comments), and replies are counted but not expanded.
- **Transcripts:** `read-transcript` uses the page's own "Show transcript" panel after expanding the description with
  "...more". Some videos (for example some Shorts or videos without captions) have no Show transcript option; the
  command says clearly that the video has no transcript. Very long transcripts are cut to stay under the host's
  64,000-character result limit: `total` says how many segments there are, and `nextSegment` where to read on.
- **Playlists:** A public playlist can contain regular videos, Shorts, or both. Regular playlist cards show title,
  channel, views, published time and length; Shorts cards show title and views and are returned with `type: "short"`.
  The playlist header shows its own "N videos" total; `read-playlist` returns the first `limit` entries and says when
  more exist.
- **My playlists:** YouTube's Playlists page may show "N videos" for ordinary playlists, "N lessons" for lesson
  playlists, or just "Mix" with no count. `list-my-playlists` returns all of them with `countLabel` and puts the count
  in `videoCount` or `lessonCount` accordingly; it never opens a playlist to look up a missing count.
- **Labels and language:** The commands find YouTube's controls by their English labels ("Show transcript", "Comments
  are turned off", etc.) and match YouTube's English interface. On a very different layout or language, a command fails
  with a clear message rather than guessing.
- **Human verification:** If YouTube shows a CAPTCHA, "unusual traffic" or "confirm you're not a bot" page, stop and
  report it to the user. Never try to solve or bypass it.

## What the user always does

- Signs in to YouTube themselves; the kit never enters credentials, one-time codes or cookies.
- Decides whether opening a video (and adding it to their watch history) is acceptable for `read-video`,
  `read-transcript` and `list-comments`.
- Performs any action that changes the account or interacts with a video (like, dislike, subscribe, comment, save to a
  playlist, share, upload, delete). This kit has no such commands and must not be used for engagement automation or
  bulk actions.
