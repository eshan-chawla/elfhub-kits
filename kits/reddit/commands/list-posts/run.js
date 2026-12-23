// Lists one subreddit's posts. Only scrolls: it opens no post and votes on nothing.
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
const LIMIT = Math.max(1, Math.min(Number(kit.inputs.limit) || 25, 100));
const NAME = String(kit.inputs.subreddit).toLowerCase();
const posts = new Map();
function collect() {
  for (const post of document.querySelectorAll("shreddit-post")) {
    const id = String(post.id || "").replace(/^t3_/, "") || (post.getAttribute("permalink") || "").split("/")[4] || "";
    if (!id || posts.has(id) || (post.getAttribute("subreddit-name") || "").toLowerCase() !== NAME) continue;
    const link = new URL(post.getAttribute("permalink") || "", location.origin).href;
    const target = post.getAttribute("content-href") || "";
    posts.set(id, {
      id,
      title: clean(post.getAttribute("post-title")),
      author: post.getAttribute("author") || "",
      score: number(post.getAttribute("score")),
      comments: number(post.getAttribute("comment-count")),
      time: when(post.getAttribute("created-timestamp")),
      type: post.getAttribute("post-type") || "",
      flair: clean((post.querySelector("shreddit-post-flair") || {}).innerText),
      pinned: post.hasAttribute("stickied") || post.hasAttribute("pinned"),
      link,
      target: post.getAttribute("post-type") === "link" ? target : "",
    });
  }
}
let since = Date.now();
let ended = false;
while (posts.size < LIMIT && kit.timeLeft() > 6000) {
  stopIfBlocked();
  const before = posts.size;
  collect();
  if (posts.size !== before) since = Date.now();
  else if (Date.now() - since > (posts.size ? 7000 : 12000)) { ended = true; break; }
  if (posts.size && posts.size < LIMIT) window.scrollTo(0, document.documentElement.scrollHeight);
  await kit.sleep(700);
}
if (!posts.size) throw new Error("No posts were found in r/" + kit.inputs.subreddit + ": it may be private, empty or not exist. Reddit shows: " + pageText().slice(0, 200));
const result = { count: 0, posts: Array.from(posts.values()).slice(0, LIMIT) };
result.count = result.posts.length;
if (posts.size > LIMIT || !ended) result.note = "only the first " + result.count + " posts are included; there may be more";
const fit = (list, message) => {
  const before = result.note;
  while (JSON.stringify(result).length > 63500 && list.length > 1) {
    list.pop();
    result.count = list.length;
    result.note = (before ? before + "; " : "") + message;
  }
};
fit(result.posts, "cut to fit the 64,000-character limit: later posts were left out");
return result;
