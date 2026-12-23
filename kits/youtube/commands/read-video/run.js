const videoId = String(kit.inputs["video-id"] || "").trim();
const link = `https://www.youtube.com/watch?v=${videoId}`;

const titleEl = await kit.waitFor("ytd-watch-metadata h1", 20000).catch(() => null);
const bodyText = ((document.body.innerText || "").replace(/\s+/g, " ").trim());
if (!titleEl) {
  if (/unusual traffic|confirm you.re not a bot|before you continue/i.test(bodyText)) {
    throw new Error("YouTube is asking for human verification; stop and try again later.");
  }
  if (/video unavailable|this video isn.t available|private video|members-only|sign in to confirm/i.test(bodyText)) {
    throw new Error("This video isn't available (it may be private, removed or region-limited).");
  }
  throw new Error("The video page didn't load.");
}
const title = kit.text(titleEl);
if (!title) throw new Error("This video has no title; it may be unavailable.");

await kit.waitFor("#owner #channel-name, #info-container, #info-strings", 10000).catch(() => null);

function pauseVideo() {
  for (const video of kit.findAll("video")) {
    try {
      if (!video.paused) video.pause();
    } catch (error) {
      // ignore a video element that can't be paused
    }
  }
}
pauseVideo();
await kit.sleep(400);
pauseVideo();
const mainVideo = kit.find("#movie_player video") || kit.find("video");
if (mainVideo && !mainVideo.paused) {
  const pauseButton = kit.findAll("button.ytp-play-button").find((button) => {
    const box = button.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && /pause/i.test(button.getAttribute("aria-label") || "");
  });
  if (pauseButton) pauseButton.click();
  await kit.sleep(400);
  pauseVideo();
}
if (mainVideo && !mainVideo.paused) throw new Error("Couldn't pause the video.");

let channel = kit.text(kit.find("#owner #channel-name a, #owner #channel-name #text, ytd-channel-name#channel-name #text"));
if (!channel) {
  const uploadInfo = kit.find("#owner ytd-video-owner-renderer #upload-info, #owner #upload-info");
  if (uploadInfo) {
    channel = kit.text(uploadInfo)
      .replace(/\s*Subscribe$/i, "")
      .replace(/\s*[\d.,]+\s*[KMB]?\s+subscribers?.*$/i, "")
      .trim();
  }
}
let subscribers = kit.text(kit.find("#owner-sub-count, #owner #owner-sub-count"));
if (!subscribers) {
  const ownerText = kit.text(kit.find("#owner"));
  const subMatch = ownerText.match(/([\d.,]+\s*[KMB]?\s+subscribers?)/i);
  if (subMatch) subscribers = subMatch[1];
}

let infoText = kit.text(kit.find("#info-container #info"));
if (!infoText) infoText = kit.text(kit.find("#info-container"));
const viewsMatch = infoText.match(/([\d.,]+\s*[KMB]?\s+views?)/i) || infoText.match(/\bNo views\b/i);
const views = viewsMatch ? viewsMatch[0].replace(/\s+/g, " ").trim() : "";
let published = kit.text(kit.find("#info-strings"));
if (!published) {
  const dateMatch = infoText.match(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},\s+\d{4}\b/);
  if (dateMatch) published = dateMatch[0];
}

let likes = "";
const likeButtons = kit.findAll("button").filter((button) => /^like this video/i.test(button.getAttribute("aria-label") || ""));
const visibleLike = likeButtons.find((button) => {
  const box = button.getBoundingClientRect();
  return box.width > 0 && box.height > 0;
}) || likeButtons[0];
if (visibleLike) {
  const likeText = kit.text(visibleLike);
  if (/^[\d.,]+[KMB]?$/i.test(likeText)) {
    likes = likeText;
  } else {
    const aria = visibleLike.getAttribute("aria-label") || "";
    const exact = aria.match(/along with ([\d,]+) other people/i);
    if (exact) likes = exact[1];
    else if (/^like this video/i.test(aria)) likes = "0";
  }
}

const expand = kit.find("#description-inline-expander #expand, tp-yt-paper-button#expand");
if (expand) {
  const box = expand.getBoundingClientRect();
  if (box.width > 0 && box.height > 0) {
    expand.click();
    await kit.sleep(600);
  }
}
let description = "";
const descAttr = kit.find("#description-inline-expander yt-attributed-string");
if (descAttr) description = kit.text(descAttr);
if (!description) {
  const descRoot = kit.find("#description-inline-expander");
  if (descRoot) {
    description = kit.text(descRoot)
      .replace(/\s*(?:…\s*)?more$/i, "")
      .replace(/\s*Show less$/i, "")
      .trim();
  }
}

const result = { title, channel, subscribers, views, published, likes, description, link, paused: true };
if (!channel || !subscribers || !views || !published) {
  result.note = "Some video details weren't shown on the page and are empty.";
}
return result;
