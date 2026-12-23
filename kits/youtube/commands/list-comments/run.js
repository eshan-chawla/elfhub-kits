const videoId = String(kit.inputs["video-id"] || "").trim();
const rawLimit = Number(kit.inputs.limit);
const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.floor(rawLimit) : 20;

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

const commentsRoot = await kit.waitFor("#comments", 15000).catch(() => null);
if (!commentsRoot) throw new Error("The comments section isn't on this video page.");

function commentsOff() {
  const text = kit.text(kit.find("#comments"));
  return /comments are turned off|comments are disabled/i.test(text);
}

const waitDeadline = Date.now() + 20000;
while (Date.now() < waitDeadline && kit.timeLeft() > 1000) {
  if (commentsOff()) break;
  if (kit.find("ytd-comment-thread-renderer")) break;
  const header = kit.find("ytd-comments-header-renderer");
  if (header && /no comments/i.test(kit.text(header))) break;
  const root = kit.find("#comments");
  if (root) root.scrollIntoView({ block: "center" });
  window.scrollBy(0, 500);
  await kit.sleep(400);
}

if (commentsOff()) {
  return {
    count: 0,
    comments: [],
    commentsTurnedOff: true,
    note: "Comments are turned off for this video.",
  };
}

function parseTotal() {
  const header = kit.find("ytd-comments-header-renderer");
  const headerText = kit.text(header);
  const match = headerText.match(/([\d,]+)\s+comments?/i);
  if (match) return parseInt(match[1].replace(/,/g, ""), 10);
  const rootText = kit.text(kit.find("#comments"));
  const rootMatch = rootText.match(/([\d,]+)\s+comments?/i);
  if (rootMatch) return parseInt(rootMatch[1].replace(/,/g, ""), 10);
  return undefined;
}

let pageTotal = parseTotal();
if (!kit.find("ytd-comment-thread-renderer")) {
  if (pageTotal === 0 || /no comments/i.test(kit.text(kit.find("#comments")))) {
    const result = { count: 0, comments: [], pageTotal: pageTotal === undefined ? 0 : pageTotal, note: "This video has no comments." };
    return result;
  }
  throw new Error("Comments didn't load on this video.");
}

let quietRounds = 0;
let previousThreads = 0;
while (kit.timeLeft() > 2500) {
  const threads = kit.findAll("ytd-comment-thread-renderer");
  if (threads.length >= limit) break;
  if (pageTotal !== undefined && threads.length >= pageTotal) break;
  if (threads.length === previousThreads) quietRounds += 1;
  else quietRounds = 0;
  previousThreads = threads.length;
  if (quietRounds >= 2) break;
  const last = threads[threads.length - 1];
  if (last) last.scrollIntoView({ block: "end" });
  window.scrollBy(0, 700);
  await kit.sleep(1800);
}
const threadEls = kit.findAll("ytd-comment-thread-renderer");
pageTotal = parseTotal();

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
const comments = [];
for (const thread of threadEls) {
  const view = thread.querySelector("ytd-comment-view-model") || thread;
  const author = kit.text(view.querySelector("#author-text, #author-text span")) || kit.text(thread.querySelector("#author-text"));
  const text = kit.text(view.querySelector("#content-text")) || kit.text(thread.querySelector("#content-text"));
  if (!text) continue;
  const key = `${thread.getAttribute("data-id") || ""}|${author}|${text}`;
  if (seen.has(key)) continue;
  seen.add(key);
  const likeText = kit.text(view.querySelector("#vote-count-middle")) || kit.text(thread.querySelector("#vote-count-middle"));
  const likes = likeText && /^\d[\d.,]*[KMB]?$/i.test(likeText) ? likeText : (likeText || "0");
  const date = kit.text(view.querySelector("#published-time-text")) || kit.text(thread.querySelector("#published-time-text"));
  const replyText = kit.text(view.querySelector("#more-replies")) || kit.text(thread.querySelector("#more-replies"));
  const replyMatch = replyText.match(/([\d,]+)\s+repl/i);
  const replyCount = replyMatch ? parseInt(replyMatch[1].replace(/,/g, ""), 10) : 0;
  comments.push({ author, text, likes, date, replyCount });
  if (comments.length >= limit) break;
}

if (comments.length === 0) throw new Error("Comments didn't load on this video.");

const fitted = fitToSize(comments);
const cutForSize = fitted.length < comments.length;
comments.length = fitted.length;
const result = { count: comments.length, comments };
if (pageTotal !== undefined) result.pageTotal = pageTotal;
const notes = [];
if (pageTotal !== undefined && comments.length < pageTotal) {
  const limited = comments.length >= limit ? ` (limit ${limit})` : "";
  notes.push(`Returned the top ${comments.length} of ${pageTotal} comments${limited}.`);
  if (cutForSize) notes.push("Cut to stay under the result size limit.");
  else if (comments.length < limit) notes.push("More comments exist but didn't load (the list may be incomplete).");
}
if (pageTotal === undefined) notes.push("YouTube didn't show a comment total.");
if (notes.length > 0) result.note = notes.join(" ");
return result;
