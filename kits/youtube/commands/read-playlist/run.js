const playlistId = String(kit.inputs["playlist-id"] || "").trim();
const rawLimit = Number(kit.inputs.limit);
const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.floor(rawLimit) : 50;
const ITEM = "ytd-playlist-video-renderer, yt-item-section-renderer yt-lockup-view-model, ytd-rich-grid-renderer > #contents > ytd-rich-item-renderer";

function parseTotal() {
  const header = kit.find("ytd-browse #header") || kit.find("yt-page-header-view-model");
  const headerText = kit.text(header);
  const match = headerText.match(/\b(\d[\d,]*)\s+(?:videos?|lessons?|episodes?)\b/i);
  if (match) return parseInt(match[1].replace(/,/g, ""), 10);
  const span = kit.findAll("span").find((element) => /^\d[\d,]*\s+(?:videos?|lessons?|episodes?)$/i.test(kit.text(element)));
  if (span) {
    const number = kit.text(span).match(/\d[\d,]*/);
    if (number) return parseInt(number[0].replace(/,/g, ""), 10);
  }
  return undefined;
}

const waitDeadline = Date.now() + 15000;
let first = null;
while (Date.now() < waitDeadline && kit.timeLeft() > 1000) {
  first = kit.find(ITEM);
  if (first) break;
  if (/404|not found/i.test(document.title || "")) break;
  const body = ((document.body.innerText || "").replace(/\s+/g, " ").trim());
  if (/this playlist|playlist.*(not available|doesn.t exist|private|unavailable)|no videos|this playlist is empty/i.test(body)) break;
  await kit.sleep(250);
}
if (/404|not found/i.test(document.title || "")) {
  throw new Error("That playlist wasn't found; it may not exist or may not be public.");
}
const initialTotal = parseTotal();
if (!first) {
  const body = ((document.body.innerText || "").replace(/\s+/g, " ").trim());
  if (/no videos|this playlist is empty/i.test(body) || initialTotal === 0) {
    return {
      playlistId,
      title: "",
      count: 0,
      pageTotal: initialTotal === undefined ? 0 : initialTotal,
      videos: [],
      note: "This playlist has no videos.",
    };
  }
  if (/playlist.*(not available|doesn.t exist|private|unavailable)|this playlist/i.test(body)) {
    throw new Error("That playlist isn't available; it may be private or removed.");
  }
  throw new Error("YouTube didn't show any videos for this playlist.");
}

// YouTube keeps a "more to load" element at the end of a list until everything is loaded. Loading stops at the
// limit or when that element is gone; if it's still there, the list isn't complete. The suggestions under a playlist
// have one too, outside the list's own section: that one doesn't count.
function moreToLoad() {
  return kit.findAll("yt-continuation-item-view-model, ytd-continuation-item-renderer")
    .some((element) => element.getClientRects().length > 0
      && element.closest("yt-item-section-renderer, ytd-playlist-video-list-renderer, ytd-rich-grid-renderer"));
}
let quietSince = Date.now();
let loadedCount = kit.findAll(ITEM).length;
const wanted = initialTotal === undefined ? limit : Math.min(limit, initialTotal);
while (loadedCount < wanted && moreToLoad() && kit.timeLeft() > 4000 && Date.now() - quietSince < 12000) {
  const last = kit.findAll(ITEM).pop();
  if (last) last.scrollIntoView({ block: "end" });
  window.scrollBy(0, 900);
  await kit.sleep(500);
  const now = kit.findAll(ITEM).length;
  if (now > loadedCount) {
    loadedCount = now;
    quietSince = Date.now();
  }
}
const list = { items: kit.findAll(ITEM), more: moreToLoad() };
if (initialTotal !== undefined && list.items.length >= initialTotal) list.more = false;
const pageTotal = parseTotal();
const headerText = kit.text(kit.find("ytd-browse #header"));
let playlistTitle = "";
const visibleH1 = kit.findAll("h1").find((heading) => {
  const box = heading.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && kit.text(heading);
});
if (visibleH1) playlistTitle = kit.text(visibleH1);
if (!playlistTitle) {
  const oldTitle = kit.find("#title yt-formatted-string, #title");
  if (oldTitle) playlistTitle = kit.text(oldTitle);
}
let owner = "";
const ownerEl = kit.findAll("yt-avatar-stack-view-model[aria-label]").find((element) => /^by /i.test(element.getAttribute("aria-label") || ""));
if (ownerEl) owner = (ownerEl.getAttribute("aria-label") || "").replace(/^by\s+/i, "").trim();
if (!owner && headerText) {
  const match = headerText.match(/by ([^•·]+?)\s*[•·]\s*Playlist/i);
  if (match) owner = match[1].trim();
}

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
const videos = [];
let shortCount = 0;
let position = 0;
for (const item of list.items) {
  position += 1;
  const isShort = item.tagName === "YTD-RICH-ITEM-RENDERER" && !!item.querySelector("ytm-shorts-lockup-view-model, shorts-lockup-view-model");
  if (isShort) {
    const root = item.querySelector("ytm-shorts-lockup-view-model, shorts-lockup-view-model") || item;
    const links = Array.from(root.querySelectorAll("a[href*='/shorts/']"));
    const titleLink = links.find((link) => kit.text(link)) || links[0];
    const href = titleLink ? titleLink.getAttribute("href") || "" : "";
    if (!href) continue;
    let url;
    try {
      url = new URL(href, location.origin);
    } catch (error) {
      continue;
    }
    const idMatch = url.pathname.match(/\/shorts\/([A-Za-z0-9_-]{11})/);
    const videoId = idMatch ? idMatch[1] : "";
    if (!videoId || seen.has(videoId)) continue;
    const title = kit.text(titleLink) || kit.text(root.querySelector("h3, .shortsLockupViewModelHostMetadataTitle"));
    if (!title) continue;
    seen.add(videoId);
    shortCount += 1;
    let views = "";
    for (const span of root.querySelectorAll("span")) {
      const value = kit.text(span);
      if (/views?$/i.test(value)) {
        views = value;
        break;
      }
    }
    videos.push({
      position,
      videoId,
      type: "short",
      title,
      channel: "",
      views,
      published: "",
      length: "",
      link: `https://www.youtube.com/watch?v=${videoId}`,
    });
  } else {
    const lockup = item.querySelector("yt-lockup-view-model") || item;
    const titleLink = lockup.querySelector("a.ytLockupMetadataViewModelTitle, h3 a[href]") || item.querySelector("a[href*='/watch']");
    if (!titleLink) continue;
    const href = titleLink.getAttribute("href") || "";
    if (!href) continue;
    let url;
    try {
      url = new URL(href, location.origin);
    } catch (error) {
      continue;
    }
    const videoId = url.searchParams.get("v") || "";
    if (!videoId || seen.has(videoId)) continue;
    const title = kit.text(titleLink) || titleLink.getAttribute("title") || "";
    if (!title) continue;
    seen.add(videoId);
    const indexParam = url.searchParams.get("index");
    if (indexParam && /^\d+$/.test(indexParam)) position = parseInt(indexParam, 10);
    let views = "";
    let published = "";
    const channelParts = [];
    for (const meta of lockup.querySelectorAll(".ytContentMetadataViewModelMetadataText")) {
      const text = kit.text(meta);
      const aria = meta.getAttribute("aria-label") || "";
      if (!text) continue;
      if (/\bviews?$/i.test(aria) || /\bviews?$/i.test(text) || /\bwatching$/i.test(aria) || /\bwatching$/i.test(text)) {
        views = text;
      } else if (/\bago$/i.test(aria) || /\bago$/i.test(text) || /^(Streamed|Premiered|Live)\b/i.test(text) || /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(text)) {
        published = text;
      } else {
        channelParts.push(text);
      }
    }
    const channel = channelParts.join(" ").replace(/\s+/g, " ").trim();
    const length = kit.text(lockup.querySelector(".ytBadgeShapeText, badge-shape[role='img'] .ytBadgeShapeText"));
    videos.push({
      position,
      videoId,
      type: "video",
      title,
      channel,
      views,
      published,
      length,
      link: `https://www.youtube.com/watch?v=${videoId}`,
    });
  }
  if (videos.length >= limit) break;
}

if (videos.length === 0) throw new Error("No videos could be read from this playlist.");
const fitted = fitToSize(videos);
const cutForSize = fitted.length < videos.length;
videos.length = fitted.length;
const result = { playlistId, title: playlistTitle, owner, count: videos.length, videos };
if (pageTotal !== undefined) result.pageTotal = pageTotal;
const notes = [];
if (pageTotal !== undefined && videos.length < pageTotal) {
  const limited = videos.length >= limit ? ` (limit ${limit})` : "";
  notes.push(`Returned the first ${videos.length} of ${pageTotal} videos in the playlist${limited}.`);
}
if (pageTotal === undefined) notes.push("YouTube didn't show a total for this playlist.");
if (shortCount > 0) notes.push(`Includes ${shortCount} Short${shortCount === 1 ? "" : "s"} (labeled type short).`);
if (cutForSize) notes.push(`Cut at ${videos.length} videos to stay under the result size limit; the playlist has more.`);
else if (videos.length >= limit && (list.more || list.items.length > videos.length)) notes.push(`Stopped at limit ${limit}; the playlist has more videos.`);
else if (list.more) notes.push("The list is incomplete: YouTube still had more videos to load.");
if (notes.length > 0) result.note = notes.join(" ");
return result;
