const rawLimit = Number(kit.inputs.limit);
const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.floor(rawLimit) : 100;
const ITEM = "ytd-rich-item-renderer";
const EMPTY = /no playlists|don.t have any playlists|playlists will appear|you haven.t created|playlists you create/i;

const waitDeadline = Date.now() + 15000;
let items = [];
while (Date.now() < waitDeadline && kit.timeLeft() > 1000) {
  items = kit.findAll(ITEM);
  if (items.length > 0) break;
  const body = ((document.body.innerText || "").replace(/\s+/g, " ").trim());
  if (EMPTY.test(body) || /sign in/i.test(body)) break;
  await kit.sleep(250);
}
if (items.length === 0) {
  const body = ((document.body.innerText || "").replace(/\s+/g, " ").trim());
  if (EMPTY.test(body)) {
    return { count: 0, playlists: [], note: "You don't have any playlists." };
  }
  if (/sign in/i.test(body) || !body) {
    throw new Error("Sign in to YouTube to see your playlists.");
  }
  throw new Error("YouTube didn't show any playlists.");
}

const list = await kit.loadAll(ITEM, { maxItems: limit, quietMilliseconds: 1200 });
// Hosts refuse a result over 64,000 characters: keep what fits and say how many were kept.
function fitToSize(items) {
  let used = 0;
  let kept = 0;
  while (kept < items.length) {
    used += JSON.stringify(items[kept]).length + 2;
    if (used > 56000) break;
    kept += 1;
  }
  return items.slice(0, kept);
}

const seen = new Set();
const playlists = [];
let lessonCount = 0;
let unknownCount = 0;
let mixCount = 0;
for (const card of list.items) {
  const lockup = card.querySelector("yt-lockup-view-model") || card;
  const titleLink = lockup.querySelector("a.ytLockupMetadataViewModelTitle, h3 a[href]");
  const title = kit.text(titleLink) || (titleLink && titleLink.getAttribute("title")) || "";
  if (!title) continue;
  const anchors = Array.from(lockup.querySelectorAll("a[href]"));
  const linkEl = anchors.find((anchor) => /\/playlist\?list=/.test(anchor.getAttribute("href") || ""))
    || anchors.find((anchor) => /[?&]list=/.test(anchor.getAttribute("href") || ""));
  const href = linkEl ? linkEl.getAttribute("href") || "" : "";
  if (!href) continue;
  let url;
  try {
    url = new URL(href, location.origin);
  } catch (error) {
    continue;
  }
  const playlistId = url.searchParams.get("list") || "";
  if (!playlistId || seen.has(playlistId)) continue;
  seen.add(playlistId);

  let visibility = "";
  for (const span of lockup.querySelectorAll("span")) {
    const text = kit.text(span);
    if (/^(Private|Unlisted|Public)$/i.test(text)) {
      visibility = text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
      break;
    }
  }

  const badgeText = kit.text(lockup.querySelector(".ytBadgeShapeText"));
  const entry = {
    title,
    playlistId,
    link: `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
    visibility,
  };
  const videoMatch = badgeText.match(/^(\d[\d,]*)\s+videos?$/i);
  const lessonMatch = badgeText.match(/^(\d[\d,]*)\s+lessons?$/i);
  if (videoMatch) {
    entry.videoCount = parseInt(videoMatch[1].replace(/,/g, ""), 10);
    entry.countLabel = "videos";
  } else if (lessonMatch) {
    entry.lessonCount = parseInt(lessonMatch[1].replace(/,/g, ""), 10);
    entry.countLabel = "lessons";
    lessonCount += 1;
  } else if (/^mix$/i.test(badgeText)) {
    entry.countLabel = "mix";
    mixCount += 1;
  } else {
    entry.countLabel = "unknown";
    unknownCount += 1;
  }
  playlists.push(entry);
  if (playlists.length >= limit) break;
}

if (playlists.length === 0) throw new Error("No playlists could be read from this page.");
const fitted = fitToSize(playlists);
const cutForSize = fitted.length < playlists.length;
playlists.length = fitted.length;
const result = { count: playlists.length, playlists };
const notes = ["YouTube doesn't show a playlist total on this page."];
if (playlists.length >= limit) notes.push(`Stopped at limit ${limit}; more playlists may exist.`);
if (!list.complete && list.reason && list.reason !== "reached maxItems" && playlists.length < limit) {
  notes.push(`The list may be incomplete (${list.reason}).`);
}
if (lessonCount > 0) notes.push(`${lessonCount} playlist${lessonCount === 1 ? " shows a lesson count" : "s show lesson counts"} instead of a video count.`);
if (mixCount > 0) notes.push(`${mixCount} Mix${mixCount === 1 ? " shows" : "es show"} no count on the page.`);
if (unknownCount > 0) notes.push(`${unknownCount} playlist${unknownCount === 1 ? " shows" : "s show"} no readable count.`);
if (cutForSize) notes.push("Cut to stay under the result size limit; there are more.");
if (kit.findAll("yt-continuation-item-view-model, ytd-continuation-item-renderer").some((element) => element.getClientRects().length > 0)) {
  notes.push("YouTube still had more to load, so the list isn't complete.");
}
result.note = notes.join(" ");
return result;
