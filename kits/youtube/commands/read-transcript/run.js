const videoId = String(kit.inputs["video-id"] || "").trim();

const pageEl = await kit.waitFor("ytd-watch-metadata, #movie_player", 20000).catch(() => null);
if (!pageEl) {
  const bodyText = ((document.body.innerText || "").replace(/\s+/g, " ").trim());
  if (/unusual traffic|confirm you.re not a bot|before you continue/i.test(bodyText)) {
    throw new Error("YouTube is asking for human verification; stop and try again later.");
  }
  if (/video unavailable|this video isn.t available|private video|members-only/i.test(bodyText)) {
    throw new Error("This video isn't available (it may be private, removed or region-limited).");
  }
  throw new Error("The video page didn't load.");
}
const pageText = ((document.body.innerText || "").replace(/\s+/g, " ").trim());
if (/unusual traffic|confirm you.re not a bot|before you continue/i.test(pageText) && !kit.find("ytd-watch-metadata h1")) {
  throw new Error("YouTube is asking for human verification; stop and try again later.");
}

await kit.waitFor("ytd-watch-metadata h1", 20000).catch(() => null);
await kit.waitFor("#description-inline-expander, #description", 8000).catch(() => null);
const expand = kit.find("#description-inline-expander #expand, tp-yt-paper-button#expand");
if (expand) {
  const box = expand.getBoundingClientRect();
  if (box.width > 0 && box.height > 0) {
    expand.click();
    await kit.sleep(1000);
  }
}

function visibleShowTranscript() {
  return kit.findAll("button").find((button) => {
    const box = button.getBoundingClientRect();
    return box.width > 0 && box.height > 0
      && /show transcript/i.test((button.getAttribute("aria-label") || "") + " " + (button.innerText || ""));
  });
}

let button = visibleShowTranscript();
for (let tries = 0; tries < 30 && !button && kit.timeLeft() > 2000; tries += 1) {
  await kit.sleep(200);
  button = visibleShowTranscript();
}
if (!button) {
  return {
    hasTranscript: false,
    count: 0,
    segments: [],
    note: "This video has no transcript: YouTube offers no Show transcript option for it.",
  };
}

button.scrollIntoView({ block: "center" });
await kit.sleep(200);
button.click();

let segmentEls = [];
let panelText = "";
const waitDeadline = Date.now() + 15000;
while (Date.now() < waitDeadline && kit.timeLeft() > 1000) {
  segmentEls = kit.findAll("transcript-segment-view-model, ytd-transcript-segment-renderer");
  if (segmentEls.length > 0) break;
  const panel = kit.find("ytd-engagement-panel-section-list-renderer[target-id*='transcript'], ytd-transcript-renderer");
  panelText = kit.text(panel);
  if (/no transcript|transcript isn.t available|not available/i.test(panelText)) break;
  await kit.sleep(250);
}

if (segmentEls.length === 0) {
  const panel = kit.find("ytd-engagement-panel-section-list-renderer[target-id*='transcript'], ytd-transcript-renderer");
  panelText = kit.text(panel);
  if (/no transcript|transcript isn.t available|not available/i.test(panelText)) {
    return { hasTranscript: false, count: 0, segments: [], note: "This video has no transcript." };
  }
  throw new Error("YouTube didn't show a transcript for this video.");
}

const segments = [];
let usedCharacters = 0;
let cut = false;
for (const segment of segmentEls) {
  const timestamp = kit.text(segment.querySelector(".ytwTranscriptSegmentViewModelTimestamp, .segment-timestamp, #timestamp"));
  let text = "";
  const textEls = Array.from(segment.querySelectorAll("span[role='text'], .segment-text, .ytwTranscriptSegmentViewModelText"));
  if (textEls.length > 0) {
    text = textEls.map((element) => kit.text(element)).filter(Boolean).join(" ").trim();
  }
  if (!text) {
    text = kit.text(segment);
    if (timestamp && text.startsWith(timestamp)) text = text.slice(timestamp.length).trim();
  }
  if (!text) continue;
  const entry = { timestamp, text };
  const size = JSON.stringify(entry).length + 2;
  if (usedCharacters + size > 58000 && segments.length > 0) {
    cut = true;
    break;
  }
  segments.push(entry);
  usedCharacters += size;
}

const result = { hasTranscript: true, count: segments.length, segments };
if (cut) {
  result.note = `Transcript cut at ${segments.length} of ${segmentEls.length} segments to stay under the result size limit.`;
} else if (segments.length === 0) {
  result.note = "The transcript panel opened but had no readable segments.";
}
return result;
