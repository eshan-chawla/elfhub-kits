// Reads one post and its comments. It presses only Reddit's own "more replies" buttons: no voting, no writing.
const clean = (text) => String(text || "").replace(/\s+/g, " ").trim();
const isShown = (element) => element.getClientRects().length > 0;
const number = (text) => (text === null || text === undefined || text === "" || Number.isNaN(Number(text)) ? null : Number(text));
const when = (text) => { const date = new Date(String(text || "").replace(/(\.\d{3})\d*\+0000$/, "$1Z")); return Number.isNaN(date.getTime()) ? "" : date.toISOString(); };
// Reddit turns some browsers away or asks for a human check: stop there, that is the user's to do.
function stopIfBlocked() {
  if (!document.body) return;
  const text = document.title + " " + (document.querySelector("shreddit-app") ? "" : document.body.innerText.slice(0, 3000));
  if (/blocked by network security|prove your humanity|verify you are human/i.test(text)) {
    throw new Error("Reddit wants a human check or has blocked this browser: open Reddit yourself in a normal window, signed in, and run again.");
  }
}
const pageText = () => clean((document.querySelector("main") || document.body).innerText);
const LIMIT = Math.max(0, Math.min(kit.inputs.limit === undefined ? 50 : Number(kit.inputs.limit) || 0, 300));
let post = null;
let since = Date.now();
while (!(post = document.querySelector("shreddit-post"))) {
  stopIfBlocked();
  if (Date.now() - since > 20000 || kit.timeLeft() < 5000) throw new Error("That post didn't open. Reddit shows: " + pageText().slice(0, 200));
  await kit.sleep(300);
}
// Text with its line breaks, also for comments Reddit has folded away.
function textOf(element) {
  if (!element) return "";
  const parts = [];
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) parts.push(child.nodeValue.replace(/\s+/g, " "));
      else if (child.nodeType !== 1 || /^(STYLE|SCRIPT|BUTTON|SVG)$/i.test(child.tagName)) continue;
      else if (child.tagName === "BR") parts.push("\n");
      else if (child.tagName === "PRE") parts.push("\n" + child.textContent.trim() + "\n");
      else {
        const block = /^(P|LI|BLOCKQUOTE|H[1-6]|UL|OL|TR|TABLE|DIV)$/.test(child.tagName);
        if (block) parts.push("\n");
        if (child.tagName === "LI") parts.push("- ");
        walk(child);
        if (block) parts.push("\n");
      }
    }
  };
  walk(element);
  return parts.join("").replace(/[ \t]*\n[ \t]*/g, "\n").replace(/\n{2,}/g, "\n").trim();
}
const comments = () => Array.from(document.querySelectorAll("shreddit-comment"));
const tree = () => document.querySelector("shreddit-comment-tree");
const total = () => number((tree() && tree().getAttribute("total-comments")) || post.getAttribute("comment-count")) || 0;
const moreButtons = () => Array.from(document.querySelectorAll('shreddit-comment-tree faceplate-partial button, shreddit-comment-tree faceplate-partial [role="button"]'))
  .filter((button) => isShown(button) && /more (repl|comment)/i.test(clean(button.innerText || button.getAttribute("aria-label"))));
let last = -1;
since = Date.now();
const pressed = new Set();
while (LIMIT > 0 && kit.timeLeft() > 8000) {
  stopIfBlocked();
  const now = comments().length;
  if (now !== last) { last = now; since = Date.now(); }
  if (now >= LIMIT || now >= total()) { if (Date.now() - since > 800) break; }
  else {
    const button = moreButtons().find((candidate) => !pressed.has(candidate));
    if (button) { pressed.add(button); button.scrollIntoView({ block: "center" }); button.click(); since = Date.now(); }
    else window.scrollTo(0, document.documentElement.scrollHeight);
    if (Date.now() - since > (now ? 6000 : 10000)) break;
  }
  await kit.sleep(700);
}

const isLink = post.getAttribute("post-type") === "link";
const read = comments().map((comment) => {
  const body = Array.from(comment.querySelectorAll('[slot="comment"]')).find((part) => part.closest("shreddit-comment") === comment);
  return {
    author: comment.getAttribute("author") || "",
    score: number(comment.getAttribute("score")),
    time: when(comment.getAttribute("created")),
    depth: Number(comment.getAttribute("depth")) || 0,
    text: textOf(body),
    link: comment.getAttribute("permalink") ? new URL(comment.getAttribute("permalink"), location.origin).href : "",
  };
});
const result = {
  id: String(post.id || "").replace(/^t3_/, "") || String(kit.inputs["post-id"]),
  title: clean(post.getAttribute("post-title")),
  subreddit: post.getAttribute("subreddit-name") || "",
  author: post.getAttribute("author") || "",
  score: number(post.getAttribute("score")),
  time: when(post.getAttribute("created-timestamp")),
  text: textOf(post.querySelector('shreddit-post-text-body [slot="text-body"], [slot="text-body"]')),
  target: isLink ? post.getAttribute("content-href") || "" : "",
  link: new URL(post.getAttribute("permalink") || location.pathname, location.origin).href,
  totalComments: total(),
  count: 0,
  comments: read.slice(0, LIMIT),
};
result.count = result.comments.length;
// A host refuses results over 64,000 characters: leave out the last comments until it fits, then say how many are in.
let cut = false;
const explain = () => {
  result.count = result.comments.length;
  if (result.count >= result.totalComments) return;
  result.note = result.count + " of " + result.totalComments + " comments are included" + (cut ? " (as many as fit in 64,000 characters)"
    : read.length >= LIMIT ? " (stopped at the limit)" : "; the rest are removed, hidden or behind links Reddit opens on a page of their own");
};
explain();
while (JSON.stringify(result).length > 63500 && result.comments.length > 1) {
  result.comments.pop();
  cut = true;
  explain();
}
return result;
