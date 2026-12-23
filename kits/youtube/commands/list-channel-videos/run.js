const handle = String(kit.inputs.handle || "").trim();
const rawLimit = Number(kit.inputs.limit);
const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.floor(rawLimit) : 20;
const ITEM = "ytd-rich-item-renderer";

function pageNotFound() {
  return /404|not found/i.test(document.title || "");
}

const waitDeadline = Date.now() + 15000;
let items = [];
while (Date.now() < waitDeadline && kit.timeLeft() > 1000) {
  items = kit.findAll(ITEM);
  if (items.length > 0) break;
  if (pageNotFound()) break;
  const body = ((document.body.innerText || "").replace(/\s+/g, " ").trim());
  if (/this channel has no videos|no videos|this channel doesn.t exist|this page isn.t available/i.test(body)) break;
  await kit.sleep(250);
}
if (pageNotFound()) throw new Error(`Channel ${handle} wasn't found (404).`);
if (items.length === 0) {
  const body = ((document.body.innerText || "").replace(/\s+/g, " ").trim());
  if (/this channel has no videos|no videos/i.test(body)) {
    return { count: 0, videos: [], note: "This channel has no videos." };
  }
  if (/this channel doesn.t exist|this page isn.t available/i.test(body)) {
    throw new Error(`Channel ${handle} wasn't found.`);
  }
  throw new Error(`No videos appeared for channel ${handle}.`);
}

let quietRounds = 0;
let previousItems = 0;
while (kit.timeLeft() > 2500) {
  const cards = kit.findAll(ITEM);
  if (cards.length >= limit) break;
  if (cards.length === previousItems) quietRounds += 1;
  else quietRounds = 0;
  previousItems = cards.length;
  if (quietRounds >= 2) break;
  const last = cards[cards.length - 1];
  if (last) last.scrollIntoView({ block: "end" });
  window.scrollBy(0, 700);
  await kit.sleep(1800);
}
const cards = kit.findAll(ITEM);

function pageChannelName() {
  const heading = kit.findAll("h1").find((element) => {
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && (kit.text(element) || element.getAttribute("aria-label"));
  });
  if (!heading) return "";
  const text = kit.text(heading);
  if (text) return text;
  return (heading.getAttribute("aria-label") || "").replace(/,\s*Verified$/i, "").trim();
}
const pageChannel = pageChannelName();

const seen = new Set();
const videos = [];
for (const card of cards) {
  const lockup = card.querySelector("yt-lockup-view-model") || card;
  const titleLink = lockup.querySelector("a.ytLockupMetadataViewModelTitle, h3 a[href]") || card.querySelector("a[href*='/watch']");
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
  let channel = channelParts.join(" ").replace(/\s+/g, " ").trim();
  if (!channel) channel = pageChannel;
  const length = kit.text(lockup.querySelector(".ytBadgeShapeText, badge-shape[role='img'] .ytBadgeShapeText"));
  videos.push({
    videoId,
    title,
    channel,
    views,
    published,
    length,
    link: `https://www.youtube.com/watch?v=${videoId}`,
  });
  if (videos.length >= limit) break;
}

if (videos.length === 0) throw new Error(`No videos could be read for channel ${handle}.`);
const result = { count: videos.length, videos };
const notes = ["YouTube doesn't show a total for a channel's videos."];
if (videos.length >= limit) notes.push(`Stopped at limit ${limit}; more videos may exist.`);
else if (kit.find("ytd-continuation-item-renderer")) notes.push("More videos may exist but didn't load (the list may be incomplete).");
result.note = notes.join(" ");
return result;
