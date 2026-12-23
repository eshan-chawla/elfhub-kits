const rawLimit = Number(kit.inputs.limit);
const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.floor(rawLimit) : 100;
const ITEM = "ytd-channel-renderer";
const EMPTY = /no subscriptions|don.t have any subscriptions|subscriptions will appear|you haven.t subscribed|subscribe to channels/i;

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
    return { count: 0, channels: [], note: "You aren't subscribed to any channels." };
  }
  if (/sign in/i.test(body) || !body) {
    throw new Error("Sign in to YouTube to see your subscriptions.");
  }
  throw new Error("YouTube didn't show any subscriptions.");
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
const channels = [];
for (const card of list.items) {
  const name = kit.text(card.querySelector("#channel-title #text, #channel-name #text, ytd-channel-name #text, #text"));
  const linkEl = card.querySelector("#main-link[href], a.channel-link[href]");
  const href = linkEl ? linkEl.getAttribute("href") || "" : "";
  if (!name || !href) continue;
  let url;
  try {
    url = new URL(href, location.origin);
  } catch (error) {
    continue;
  }
  const link = url.href;
  if (seen.has(link)) continue;
  seen.add(link);
  const handleText = kit.text(card.querySelector("#subscribers"));
  let handle = "";
  if (/^@/.test(handleText)) handle = handleText;
  else if (/^\/@/.test(url.pathname)) handle = url.pathname.split("/")[1] || "";
  const subscribers = kit.text(card.querySelector("#video-count"));
  channels.push({ name, handle, subscribers, link });
  if (channels.length >= limit) break;
}

if (channels.length === 0) throw new Error("No subscriptions could be read from this page.");
const fitted = fitToSize(channels);
const cutForSize = fitted.length < channels.length;
channels.length = fitted.length;
const result = { count: channels.length, channels };
const notes = ["YouTube doesn't show a subscription total on this page."];
if (channels.length >= limit) notes.push(`Stopped at limit ${limit}; more subscriptions may exist.`);
if (!list.complete && list.reason && list.reason !== "reached maxItems" && channels.length < limit) {
  notes.push(`The list may be incomplete (${list.reason}).`);
}
if (cutForSize) notes.push("Cut to stay under the result size limit; there are more.");
if (kit.findAll("yt-continuation-item-view-model, ytd-continuation-item-renderer").some((element) => element.getClientRects().length > 0)) {
  notes.push("YouTube still had more to load, so the list isn't complete.");
}
result.note = notes.join(" ");
return result;
