const query = String(kit.inputs.query || "").trim();
if (!query) throw new Error("Give a search query.");
const rawLimit = Number(kit.inputs.limit);
const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.floor(rawLimit) : 20;

const ITEM = "ytd-video-renderer";
const AD_ANCESTOR = "ytd-ad-slot-renderer, ytd-promoted-video-renderer, ytd-promoted-sparkles-web-renderer, ytd-search-pyv-renderer";

function emptyMessage() {
  const text = kit.text(kit.find("#contents")) || kit.text(kit.find("ytd-section-list-renderer")) || ((document.body.innerText || "").replace(/\s+/g, " ").trim());
  if (/no results found|did not match any|try different keywords|no videos found|check your spelling/i.test(text)) {
    return text.slice(0, 200);
  }
  return "";
}

const waitDeadline = Date.now() + 15000;
let first = null;
while (Date.now() < waitDeadline && kit.timeLeft() > 1000) {
  first = kit.find(ITEM);
  if (first) break;
  if (emptyMessage()) break;
  await kit.sleep(200);
}
if (!first) {
  const message = emptyMessage();
  if (message) return { count: 0, videos: [], note: "No results found for this query." };
  throw new Error("YouTube didn't show any video results for this query.");
}

let quietRounds = 0;
let previousOrganic = 0;
while (kit.timeLeft() > 2500) {
  const cards = kit.findAll(ITEM);
  const organicCount = cards.filter((card) => !card.closest(AD_ANCESTOR)).length;
  if (organicCount >= limit + 1) break;
  if (organicCount === previousOrganic) quietRounds += 1;
  else quietRounds = 0;
  previousOrganic = organicCount;
  if (quietRounds >= 2) break;
  const last = cards[cards.length - 1];
  if (last) last.scrollIntoView({ block: "end" });
  window.scrollBy(0, 700);
  await kit.sleep(1800);
}

const cards = kit.findAll(ITEM);
const seen = new Set();
const allVideos = [];
for (const card of cards) {
  if (card.closest(AD_ANCESTOR)) continue;
  const linkEl = card.querySelector("a#video-title, a[href*='/watch']");
  const href = linkEl ? linkEl.getAttribute("href") : "";
  if (!href) continue;
  let url;
  try {
    url = new URL(href, location.origin);
  } catch (error) {
    continue;
  }
  const videoId = url.searchParams.get("v") || "";
  const key = videoId || url.href;
  if (seen.has(key)) continue;
  seen.add(key);
  const title = kit.text(card.querySelector("a#video-title, #video-title, h3 a"));
  if (!title) continue;
  const metaSpans = Array.from(card.querySelectorAll("#metadata-line span")).map((span) => kit.text(span)).filter(Boolean);
  let views = "";
  let published = "";
  for (const value of metaSpans) {
    if (!published && /(ago|^Streamed|^Premiered|^Live)/i.test(value)) {
      published = value;
    } else if (!views) {
      views = value;
    } else if (!published) {
      published = value;
    }
  }
  const channel = kit.text(card.querySelector("#channel-name #text, #channel-name a, #channel-name"));
  let length = kit.text(card.querySelector("ytd-thumbnail-overlay-time-status-renderer .ytBadgeShapeText"));
  if (!length) length = kit.text(card.querySelector("ytd-thumbnail-overlay-time-status-renderer badge-shape"));
  allVideos.push({
    videoId,
    title,
    channel,
    views,
    published,
    length,
    link: videoId ? `https://www.youtube.com/watch?v=${videoId}` : url.href,
  });
}

const videos = allVideos.slice(0, limit);
const result = { count: videos.length, videos };
const notes = ["YouTube search has no total; ads and Shorts are left out."];
const mayHaveMore = allVideos.length > limit
  || (videos.length >= limit && !!kit.find("ytd-continuation-item-renderer"));
if (videos.length >= limit) {
  notes.push(`Stopped at limit ${limit}${mayHaveMore ? "; more results may exist" : ""}.`);
} else if (kit.find("ytd-continuation-item-renderer")) {
  notes.push(`YouTube's results may continue beyond the ${videos.length} returned (list may be incomplete).`);
}
if (videos.length === 0) {
  result.note = "No regular video results were found (ads and Shorts are left out).";
} else {
  result.note = notes.join(" ");
}
return result;
