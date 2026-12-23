// Searches Reddit with its own search. Only scrolls the results: it opens no post and votes on nothing.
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
const posts = new Map();
function collect() {
  for (const unit of document.querySelectorAll('[data-testid="search-post-unit"], [data-testid="search-sdui-post"]')) {
    const title = unit.querySelector('a[data-testid="post-title-text"], a[data-testid="post-title"]');
    const path = title ? new URL(title.getAttribute("href"), location.origin).pathname : "";
    const found = path.match(/^\/(r|user)\/([^/]+)\/comments\/([a-z0-9]+)/i);
    if (!found || posts.has(found[3])) continue;
    const row = unit.querySelector('[data-testid="search-counter-row"]');
    const count = (word) => {
      // Each number is followed by its word: "12 votes · 3 comments".
      for (const part of row ? row.querySelectorAll("faceplate-number") : []) {
        const around = clean(part.parentElement === row ? (part.nextSibling || {}).textContent : part.parentElement.textContent);
        if (new RegExp(word, "i").test(around)) return number(part.getAttribute("number"));
      }
      return null;
    };
    const age = unit.querySelector("faceplate-timeago");
    posts.set(found[3], {
      id: found[3],
      title: clean(title.getAttribute("aria-label") || title.innerText),
      subreddit: found[1] === "r" ? found[2] : "u/" + found[2],
      votes: count("vote"),
      comments: count("comment"),
      time: when(age ? age.getAttribute("ts") : ""),
      link: location.origin + path,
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
const result = { count: 0, posts: Array.from(posts.values()).slice(0, LIMIT) };
result.count = result.posts.length;
if (!result.count) result.note = "no posts were found; Reddit shows: " + pageText().slice(0, 200);
else if (posts.size > LIMIT || !ended) result.note = "only the first " + result.count + " posts are included; there may be more";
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
